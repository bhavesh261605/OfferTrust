-- Offer document pipeline, duplicate detection, company confirmation and public
-- confirmation lookup. Functions taking p_owner / p_actor are executable by the service role
-- only: the Next.js server authenticates the user, validates and hashes the file, and then
-- passes the verified user id. Everything else derives the caller from auth.uid().

-- ---------------------------------------------------------------------------
-- Trusted backend: registration and processing
-- ---------------------------------------------------------------------------
create or replace function public.register_offer_document(
  p_owner uuid,
  p_document_id uuid,
  p_storage_path text,
  p_filename text,
  p_mime_type text,
  p_size_bytes integer,
  p_sha256 text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_same_owner_match uuid;
  v_cross_matches integer;
begin
  if private.role_of(p_owner) is distinct from 'candidate' then
    perform private.fail('OT403', 'Only active candidate accounts can upload offer letters');
  end if;
  if p_sha256 !~ '^[0-9a-f]{64}$' then
    perform private.fail('OT422', 'Invalid document fingerprint');
  end if;
  if split_part(p_storage_path, '/', 1) <> p_owner::text then
    perform private.fail('OT422', 'Storage path must be inside the owner folder');
  end if;

  -- Level 1-3 exact duplicate detection on the SHA-256 fingerprint.
  select d.id into v_same_owner_match
  from public.document_fingerprints f
  join public.offer_documents d on d.id = f.document_id
  where f.sha256 = p_sha256 and d.owner_id = p_owner
  order by d.created_at
  limit 1;

  select count(*) into v_cross_matches
  from public.document_fingerprints f
  join public.offer_documents d on d.id = f.document_id
  where f.sha256 = p_sha256 and d.owner_id <> p_owner;

  insert into public.offer_documents (id, owner_id, storage_path, original_filename, mime_type, size_bytes, duplicate_of)
  values (p_document_id, p_owner, p_storage_path, p_filename, p_mime_type, p_size_bytes, v_same_owner_match);

  insert into public.document_fingerprints (document_id, sha256) values (p_document_id, p_sha256);

  perform private.log_event('document.uploaded', 'offer_document', p_document_id,
    jsonb_build_object('mime_type', p_mime_type, 'size_bytes', p_size_bytes), p_owner);
  perform private.log_event('document.fingerprinted', 'offer_document', p_document_id,
    jsonb_build_object('algorithm', 'SHA-256', 'sha256', p_sha256,
      'same_account_duplicate', v_same_owner_match is not null,
      'cross_account_matches', v_cross_matches), p_owner);

  return jsonb_build_object(
    'documentId', p_document_id,
    'sha256', p_sha256,
    'sameAccountDuplicateOf', v_same_owner_match,
    'crossAccountMatches', v_cross_matches
  );
end;
$$;

create or replace function public.start_document_processing(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.offer_documents
  set processing_status = 'processing',
      processing_error = null,
      verification_status = case
        when verification_status in ('pending', 'flagged') then 'processing'::public.verification_status
        else verification_status
      end
  where id = p_document_id;
  if not found then
    perform private.fail('OT404', 'Document not found');
  end if;
end;
$$;

create or replace function public.record_document_extraction(
  p_document_id uuid,
  p_provider text,
  p_confidence numeric,
  p_fields jsonb,
  p_text_sha256 text,
  p_minhash integer[],
  p_lsh_bands text[],
  p_metadata jsonb default '{}'::jsonb
) returns smallint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version smallint;
  v_fields public.extracted_offer_details;
begin
  if not exists (select 1 from public.offer_documents where id = p_document_id) then
    perform private.fail('OT404', 'Document not found');
  end if;

  v_fields := jsonb_populate_record(null::public.extracted_offer_details, coalesce(p_fields, '{}'::jsonb));
  select coalesce(max(version), 0) + 1 into v_version
  from public.extracted_offer_details where document_id = p_document_id;

  insert into public.extracted_offer_details (
    document_id, version, source, provider, confidence, candidate_name, company_name, job_title,
    department, currency, annual_ctc, fixed_compensation, variable_compensation, bonus,
    joining_date, issue_date, signatory, offer_reference, issuer_email, issuer_domain
  ) values (
    p_document_id, v_version, 'automated', p_provider, p_confidence, v_fields.candidate_name,
    v_fields.company_name, v_fields.job_title, v_fields.department, v_fields.currency,
    v_fields.annual_ctc, v_fields.fixed_compensation, v_fields.variable_compensation, v_fields.bonus,
    v_fields.joining_date, v_fields.issue_date, v_fields.signatory, v_fields.offer_reference,
    lower(v_fields.issuer_email), lower(v_fields.issuer_domain)
  );

  update public.document_fingerprints
  set text_sha256 = p_text_sha256, minhash = p_minhash, lsh_bands = p_lsh_bands
  where document_id = p_document_id;

  update public.offer_documents
  set document_metadata = coalesce(p_metadata, '{}'::jsonb)
  where id = p_document_id;

  perform private.log_event('document.extracted', 'offer_document', p_document_id,
    jsonb_build_object('provider', p_provider, 'confidence', p_confidence, 'version', v_version),
    (select owner_id from public.offer_documents where id = p_document_id));
  return v_version;
end;
$$;

-- Explainable duplicate / similarity matches for one document. Identifiers of documents owned
-- by other accounts are never returned.
create or replace function public.get_document_matches(p_document_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select d.id, d.owner_id, f.sha256, f.text_sha256, f.minhash, f.lsh_bands,
           c.candidate_name, c.company_name, c.offer_reference, c.annual_ctc, c.fixed_compensation
    from public.offer_documents d
    join public.document_fingerprints f on f.document_id = d.id
    left join lateral (
      select e.candidate_name, e.company_name, e.offer_reference, e.annual_ctc, e.fixed_compensation
      from public.extracted_offer_details e where e.document_id = d.id order by e.version desc limit 1
    ) c on true
    where d.id = p_document_id
  ),
  -- Each branch is capped so a very common template (thousands of offers from one employer)
  -- cannot make matching unbounded; the most recent candidates are kept.
  candidates as (
    select o.document_id, 1 as priority, 'exact' as match_type, 1.0::numeric as similarity
    from me cross join lateral (
      select f.document_id from public.document_fingerprints f
      where f.sha256 = me.sha256 and f.document_id <> me.id
      order by f.created_at limit 50
    ) o
    union all
    select o.document_id, 2, 'same_text', 1.0
    from me cross join lateral (
      select f.document_id from public.document_fingerprints f
      where me.text_sha256 is not null and f.text_sha256 = me.text_sha256
        and f.sha256 <> me.sha256 and f.document_id <> me.id
      order by f.created_at limit 50
    ) o
    union all
    select o.document_id, 3, 'similar',
      (select count(*) from generate_subscripts(me.minhash, 1) i where me.minhash[i] = o.minhash[i])::numeric / 64
    from me cross join lateral (
      select f.document_id, f.minhash from public.document_fingerprints f
      where me.lsh_bands is not null and f.lsh_bands && me.lsh_bands
        and f.document_id <> me.id and f.sha256 <> me.sha256 and f.text_sha256 is distinct from me.text_sha256
      order by f.created_at desc limit 200
    ) o
    union all
    select x.document_id, 4, 'shared_reference', null
    from me cross join lateral (
      select e.document_id from public.extracted_offer_details e
      where me.offer_reference is not null and upper(e.offer_reference) = upper(me.offer_reference)
        and e.document_id <> me.id
        and e.version = (select max(y.version) from public.extracted_offer_details y where y.document_id = e.document_id)
      order by e.created_at desc limit 50
    ) x
  ),
  ranked as (
    select distinct on (document_id) document_id, priority, match_type, similarity
    from candidates
    where match_type <> 'similar' or similarity >= 0.5
    order by document_id, priority
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'matchType', r.match_type,
      'similarity', round(coalesce(r.similarity, 0), 2),
      'sameOwner', d.owner_id = me.owner_id,
      'documentId', case when d.owner_id = me.owner_id then d.id end,
      'uploadedAt', d.created_at,
      'sameCandidate', lower(btrim(c.candidate_name)) = lower(btrim(me.candidate_name)),
      'sameCompany', lower(btrim(c.company_name)) = lower(btrim(me.company_name)),
      'sameReference', upper(c.offer_reference) = upper(me.offer_reference),
      'compensationDiffers', (c.annual_ctc is distinct from me.annual_ctc and c.annual_ctc is not null and me.annual_ctc is not null)
        or (c.fixed_compensation is distinct from me.fixed_compensation and c.fixed_compensation is not null and me.fixed_compensation is not null)
    ) order by r.priority, d.created_at), '[]'::jsonb)
  from (select * from ranked order by priority limit 25) r
  cross join me
  join public.offer_documents d on d.id = r.document_id
  left join lateral (
    select e.candidate_name, e.company_name, e.offer_reference, e.annual_ctc, e.fixed_compensation
    from public.extracted_offer_details e where e.document_id = r.document_id order by e.version desc limit 1
  ) c on true;
$$;

-- Everything the rules engine needs, in a single round trip.
create or replace function public.get_analysis_context(p_document_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_doc public.offer_documents;
  v_current jsonb;
  v_automated jsonb;
  v_issuer_domain text;
  v_company_name text;
  v_reference text;
  v_company jsonb;
  v_company_id uuid;
begin
  select * into v_doc from public.offer_documents where id = p_document_id;
  if not found then
    perform private.fail('OT404', 'Document not found');
  end if;

  select to_jsonb(e) into v_current from public.extracted_offer_details e
  where e.document_id = p_document_id order by e.version desc limit 1;
  select to_jsonb(e) into v_automated from public.extracted_offer_details e
  where e.document_id = p_document_id and e.source = 'automated'
  order by e.version desc limit 1;

  v_issuer_domain := lower(v_current ->> 'issuer_domain');
  v_company_name := lower(btrim(v_current ->> 'company_name'));
  v_reference := upper(v_current ->> 'offer_reference');

  -- Company resolution: the claimed name is authoritative for "who issued this"; the domain is
  -- evaluated separately by the rules engine. Fall back to the domain when no name was found.
  select c.id, jsonb_build_object(
      'id', c.id, 'name', c.name, 'emailDomain', c.email_domain,
      'verificationStatus', c.verification_status,
      'issuesReferences', exists (select 1 from public.offer_references r where r.company_id = c.id)
    )
  into v_company_id, v_company
  from public.companies c
  where (v_company_name is not null and (
           lower(c.name) = v_company_name or lower(c.legal_name) = v_company_name
           or extensions.similarity(lower(c.name), v_company_name) > 0.55))
     or (v_company_name is null and v_issuer_domain is not null and (
           lower(c.email_domain) = v_issuer_domain or v_issuer_domain like '%.' || lower(c.email_domain)))
  order by (c.verification_status = 'verified') desc,
           extensions.similarity(lower(c.name), coalesce(v_company_name, '')) desc
  limit 1;

  return jsonb_build_object(
    'document', jsonb_build_object(
      'id', v_doc.id, 'ownerId', v_doc.owner_id, 'mimeType', v_doc.mime_type,
      'createdAt', v_doc.created_at, 'verificationStatus', v_doc.verification_status,
      'metadata', v_doc.document_metadata
    ),
    'ownerName', (select full_name from public.profiles where id = v_doc.owner_id),
    'current', v_current,
    'automated', v_automated,
    'matches', public.get_document_matches(p_document_id),
    'company', v_company,
    'reference', (
      select jsonb_build_object(
        'companyId', r.company_id, 'candidateName', r.candidate_name, 'candidateEmail', r.candidate_email,
        'jobTitle', r.job_title, 'issueDate', r.issue_date, 'annualCtc', r.annual_ctc, 'status', r.status
      )
      from public.offer_references r
      where v_reference is not null and upper(r.reference_code) = v_reference
      limit 1
    ),
    'verifiedDomains', coalesce((
      select jsonb_agg(jsonb_build_object('name', c.name, 'domain', lower(c.email_domain)))
      from (select name, email_domain from public.companies where verification_status = 'verified' limit 2000) c
    ), '[]'::jsonb),
    'registryHits', coalesce((
      select jsonb_agg(jsonb_build_object('caseNumber', g.case_number, 'reference', g.public_entity_reference))
      from public.fraud_registry g
      where g.status in ('published', 'under_appeal') and (
        (v_issuer_domain is not null and lower(g.public_entity_reference) like '%' || v_issuer_domain || '%')
        or (v_company_name is not null and g.entity_type in ('company', 'website', 'email_domain')
            and lower(g.public_entity_reference) = v_company_name)
      )
    ), '[]'::jsonb),
    'companyDisputed', exists (
      select 1 from public.verification_evidence e
      where e.document_id = p_document_id and e.evidence_type = 'company_dispute'
    ),
    'companyId', v_company_id
  );
end;
$$;

create or replace function public.record_document_analysis(
  p_document_id uuid,
  p_engine_version text,
  p_extraction_version smallint,
  p_risk_level public.risk_level,
  p_risk_score smallint,
  p_findings jsonb,
  p_company_id uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result_id uuid;
  v_doc public.offer_documents;
begin
  select * into v_doc from public.offer_documents where id = p_document_id for update;
  if not found then
    perform private.fail('OT404', 'Document not found');
  end if;

  insert into public.verification_results (document_id, engine_version, extraction_version, risk_level, risk_score, findings)
  values (p_document_id, p_engine_version, p_extraction_version, p_risk_level, p_risk_score, coalesce(p_findings, '[]'::jsonb))
  returning id into v_result_id;

  update public.offer_documents
  set risk_level = p_risk_level,
      risk_score = p_risk_score,
      processing_status = 'completed',
      processing_error = null,
      company_id = coalesce(company_id, p_company_id),
      verification_status = case
        when verification_status in ('verified', 'rejected') then verification_status
        when p_risk_level = 'high' then 'flagged'::public.verification_status
        else 'pending'::public.verification_status
      end
  where id = p_document_id;

  perform private.notify(v_doc.owner_id, 'document.analyzed',
    case when p_risk_level = 'high' then 'Offer analysis found significant anomalies'
         else 'Offer analysis complete' end,
    format('Automated analysis of "%s" finished with %s risk. Analysis is a risk indicator, not proof.',
      v_doc.original_filename, p_risk_level),
    '/app/offers/' || p_document_id);

  perform private.log_event('document.analyzed', 'offer_document', p_document_id,
    jsonb_build_object('risk_level', p_risk_level, 'risk_score', p_risk_score,
      'rule_ids', (select coalesce(jsonb_agg(f -> 'ruleId'), '[]'::jsonb) from jsonb_array_elements(coalesce(p_findings, '[]'::jsonb)) f),
      'engine_version', p_engine_version),
    v_doc.owner_id);
  return v_result_id;
end;
$$;

create or replace function public.fail_document_processing(p_document_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.offer_documents;
begin
  update public.offer_documents
  set processing_status = 'failed',
      processing_error = left(p_error, 500),
      verification_status = case when verification_status = 'processing'
        then 'pending'::public.verification_status else verification_status end
  where id = p_document_id
  returning * into v_doc;
  if not found then
    perform private.fail('OT404', 'Document not found');
  end if;

  perform private.notify(v_doc.owner_id, 'document.processing_failed', 'We could not read your offer letter',
    'Automatic extraction failed. You can enter the offer details manually.', '/app/offers/' || p_document_id);
  perform private.log_event('document.processing_failed', 'offer_document', p_document_id,
    jsonb_build_object('error', left(p_error, 200)), v_doc.owner_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Candidate actions
-- ---------------------------------------------------------------------------
create or replace function public.correct_extracted_details(p_document_id uuid, p_changes jsonb)
returns smallint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('candidate');
  v_doc public.offer_documents;
  v_current jsonb;
  v_merged public.extracted_offer_details;
  v_version smallint;
  v_allowed text[] := array['candidate_name', 'company_name', 'job_title', 'department', 'currency',
    'annual_ctc', 'fixed_compensation', 'variable_compensation', 'bonus', 'joining_date', 'issue_date',
    'signatory', 'offer_reference', 'issuer_email', 'issuer_domain'];
  v_keys text[];
begin
  select * into v_doc from public.offer_documents where id = p_document_id for update;
  if not found or v_doc.owner_id <> v_actor then
    perform private.fail('OT404', 'Document not found');
  end if;
  if v_doc.verification_status in ('verified', 'rejected') then
    perform private.fail('OT409', 'Verified or rejected documents can no longer be edited');
  end if;
  if v_doc.processing_status not in ('completed', 'failed') then
    perform private.fail('OT409', 'Please wait until processing has finished');
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    perform private.fail('OT422', 'No changes supplied');
  end if;
  select array_agg(k) into v_keys from jsonb_object_keys(p_changes) k;
  if not (v_keys <@ v_allowed) then
    perform private.fail('OT422', 'One or more fields cannot be corrected');
  end if;

  select to_jsonb(e) into v_current from public.extracted_offer_details e
  where e.document_id = p_document_id order by e.version desc limit 1;
  v_merged := jsonb_populate_record(null::public.extracted_offer_details, coalesce(v_current, '{}'::jsonb) || p_changes);
  select coalesce(max(version), 0) + 1 into v_version
  from public.extracted_offer_details where document_id = p_document_id;

  insert into public.extracted_offer_details (
    document_id, version, source, provider, confidence, candidate_name, company_name, job_title,
    department, currency, annual_ctc, fixed_compensation, variable_compensation, bonus,
    joining_date, issue_date, signatory, offer_reference, issuer_email, issuer_domain, created_by
  ) values (
    p_document_id, v_version, 'user_correction', 'manual', null, v_merged.candidate_name,
    v_merged.company_name, v_merged.job_title, v_merged.department, v_merged.currency,
    v_merged.annual_ctc, v_merged.fixed_compensation, v_merged.variable_compensation, v_merged.bonus,
    v_merged.joining_date, v_merged.issue_date, v_merged.signatory, v_merged.offer_reference,
    lower(v_merged.issuer_email), lower(v_merged.issuer_domain), v_actor
  );

  perform private.log_event('document.extraction_corrected', 'offer_document', p_document_id,
    jsonb_build_object('version', v_version, 'fields', to_jsonb(v_keys)));
  return v_version;
end;
$$;

create or replace function public.request_document_verification(
  p_document_id uuid,
  p_company_id uuid,
  p_message text default null,
  p_share_compensation boolean default false
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('candidate');
  v_doc public.offer_documents;
  v_details public.extracted_offer_details;
  v_company public.companies;
  v_id uuid;
begin
  select * into v_doc from public.offer_documents where id = p_document_id for update;
  if not found or v_doc.owner_id <> v_actor then
    perform private.fail('OT404', 'Document not found');
  end if;
  if v_doc.verification_status in ('verified', 'rejected') then
    perform private.fail('OT409', 'This document already has a final verification outcome');
  end if;
  if v_doc.processing_status not in ('completed', 'failed') then
    perform private.fail('OT409', 'Please wait until processing has finished');
  end if;

  select * into v_company from public.companies where id = p_company_id;
  if not found or v_company.verification_status <> 'verified' then
    perform private.fail('OT409', 'Only verified companies can confirm offers');
  end if;

  select * into v_details from public.extracted_offer_details
  where document_id = p_document_id order by version desc limit 1;

  begin
    insert into public.verification_requests (
      kind, document_id, company_id, requested_by, offer_reference, candidate_name, job_title,
      share_compensation, message
    ) values (
      'document_confirmation', p_document_id, p_company_id, v_actor, v_details.offer_reference,
      v_details.candidate_name, v_details.job_title, coalesce(p_share_compensation, false),
      nullif(btrim(p_message), '')
    ) returning id into v_id;
  exception when unique_violation then
    perform private.fail('OT409', 'A confirmation request for this document is already open');
  end;

  update public.offer_documents set company_id = p_company_id where id = p_document_id;

  perform private.notify_company_admins(p_company_id, 'verification.requested', 'Offer confirmation requested',
    'A candidate asked your company to confirm an offer letter.', '/app/company/confirmations/' || v_id);
  perform private.log_event('verification.requested', 'verification_request', v_id,
    jsonb_build_object('document_id', p_document_id, 'company_id', p_company_id,
      'kind', 'document_confirmation', 'share_compensation', coalesce(p_share_compensation, false)));
  return v_id;
end;
$$;

create or replace function public.cancel_verification_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('candidate', 'hr');
begin
  update public.verification_requests set status = 'cancelled'
  where id = p_request_id and requested_by = v_actor and status = 'awaiting_company';
  if not found then
    perform private.fail('OT409', 'Only open requests that you created can be cancelled');
  end if;
  perform private.log_event('verification.cancelled', 'verification_request', p_request_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- HR reference checks
-- ---------------------------------------------------------------------------
create or replace function public.create_reference_check(
  p_company_id uuid,
  p_offer_reference text,
  p_candidate_email text,
  p_candidate_name text default null,
  p_job_title text default null,
  p_message text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('hr');
  v_id uuid;
begin
  if not exists (
    select 1 from public.company_members m join public.companies c on c.id = m.company_id
    where m.user_id = v_actor and m.status = 'active' and c.verification_status = 'verified'
  ) then
    perform private.fail('OT403', 'Join a verified company before requesting verifications');
  end if;
  if not exists (select 1 from public.companies where id = p_company_id and verification_status = 'verified') then
    perform private.fail('OT409', 'Only verified companies can confirm offers');
  end if;
  if coalesce(btrim(p_offer_reference), '') = '' or coalesce(btrim(p_candidate_email), '') = '' then
    perform private.fail('OT422', 'Offer reference and candidate email are required');
  end if;
  perform private.enforce_rate_limit(v_actor, 'verification.reference_check', 20, 3600);

  insert into public.verification_requests (
    kind, company_id, requested_by, offer_reference, candidate_email, candidate_name, job_title, message
  ) values (
    'reference_check', p_company_id, v_actor, upper(btrim(p_offer_reference)), lower(btrim(p_candidate_email)),
    nullif(btrim(p_candidate_name), ''), nullif(btrim(p_job_title), ''), nullif(btrim(p_message), '')
  ) returning id into v_id;

  perform private.notify_company_admins(p_company_id, 'verification.reference_check', 'Offer reference check requested',
    'An HR professional asked your company to confirm an offer reference.', '/app/company/confirmations/' || v_id);
  perform private.log_event('verification.requested', 'verification_request', v_id,
    jsonb_build_object('company_id', p_company_id, 'kind', 'reference_check'));
  return v_id;
end;
$$;

-- Claims shown to the confirming company (and to the requester). Compensation is included
-- only when the candidate explicitly opted to share it for confirmation.
create or replace function public.get_verification_claims(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.verification_requests;
  v_is_company boolean;
  v_details public.extracted_offer_details;
  v_requester public.profiles;
  v_claims jsonb;
  v_ref public.offer_references;
  v_lookup text;
begin
  perform private.require_role('candidate', 'hr', 'company_admin', 'moderator');
  select * into v_req from public.verification_requests where id = p_request_id;
  if not found then
    perform private.fail('OT404', 'Request not found');
  end if;
  v_is_company := private.is_company_admin(v_req.company_id) or private.is_moderator();
  if not (v_is_company or v_req.requested_by = auth.uid()) then
    perform private.fail('OT404', 'Request not found');
  end if;

  select * into v_requester from public.profiles where id = v_req.requested_by;

  if v_req.kind = 'document_confirmation' then
    select * into v_details from public.extracted_offer_details
    where document_id = v_req.document_id order by version desc limit 1;
    v_claims := jsonb_build_object(
      'candidateName', v_details.candidate_name,
      'candidateEmail', v_requester.email,
      'companyName', v_details.company_name,
      'jobTitle', v_details.job_title,
      'department', v_details.department,
      'issueDate', v_details.issue_date,
      'joiningDate', v_details.joining_date,
      'offerReference', v_details.offer_reference,
      'signatory', v_details.signatory,
      'issuerEmail', v_details.issuer_email,
      'documentSha256', (select sha256 from public.document_fingerprints where document_id = v_req.document_id),
      'compensation', case when v_req.share_compensation then jsonb_build_object(
        'currency', v_details.currency, 'annualCtc', v_details.annual_ctc,
        'fixedCompensation', v_details.fixed_compensation,
        'variableCompensation', v_details.variable_compensation, 'bonus', v_details.bonus) end
    );
    v_lookup := upper(v_details.offer_reference);
  else
    v_claims := jsonb_build_object(
      'candidateName', v_req.candidate_name,
      'candidateEmail', v_req.candidate_email,
      'jobTitle', v_req.job_title,
      'offerReference', v_req.offer_reference,
      'requesterCompanies', (
        select coalesce(jsonb_agg(c.name), '[]'::jsonb)
        from public.company_members m join public.companies c on c.id = m.company_id
        where m.user_id = v_req.requested_by and m.status = 'active' and c.verification_status = 'verified'
      )
    );
    v_lookup := upper(v_req.offer_reference);
  end if;

  if v_is_company and v_lookup is not null then
    select * into v_ref from public.offer_references
    where company_id = v_req.company_id and upper(reference_code) = v_lookup;
  end if;

  return jsonb_build_object(
    'request', jsonb_build_object(
      'id', v_req.id, 'kind', v_req.kind, 'status', v_req.status, 'createdAt', v_req.created_at,
      'message', v_req.message, 'shareCompensation', v_req.share_compensation,
      'companyId', v_req.company_id, 'documentId', v_req.document_id,
      'companyName', (select name from public.companies where id = v_req.company_id),
      'responseNotes', v_req.response_notes, 'respondedAt', v_req.responded_at
    ),
    'requester', jsonb_build_object('name', v_requester.full_name, 'role', v_requester.role),
    'claims', v_claims,
    'referenceMatch', case
      when not v_is_company then null
      when v_ref.id is null then jsonb_build_object('found', false)
      else jsonb_build_object(
        'found', true,
        'status', v_ref.status,
        'candidateNameMatches', lower(btrim(v_ref.candidate_name)) = lower(btrim(v_claims ->> 'candidateName')),
        'candidateEmailMatches', lower(v_ref.candidate_email) = lower(v_claims ->> 'candidateEmail'),
        'jobTitleMatches', lower(btrim(v_ref.job_title)) = lower(btrim(v_claims ->> 'jobTitle')),
        'issueDateMatches', v_ref.issue_date::text = (v_claims ->> 'issueDate'),
        'ctcMatches', case when v_claims -> 'compensation' ->> 'annualCtc' is null then null
          else v_ref.annual_ctc = (v_claims -> 'compensation' ->> 'annualCtc')::numeric end
      )
    end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Company confirmation (authoritative verification)
-- ---------------------------------------------------------------------------
create or replace function public.respond_to_verification_request(
  p_request_id uuid,
  p_decision text,
  p_confirmed_fields text[],
  p_notes text default null
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('company_admin');
  v_req public.verification_requests;
  v_company public.companies;
  v_code text;
  v_sha text;
  v_fields text[] := coalesce(p_confirmed_fields, '{}');
  v_reference text;
begin
  select * into v_req from public.verification_requests where id = p_request_id for update;
  if not found or not private.is_company_admin(v_req.company_id) then
    perform private.fail('OT404', 'Request not found');
  end if;
  select * into v_company from public.companies where id = v_req.company_id;
  if v_company.verification_status <> 'verified' then
    perform private.fail('OT409', 'Your company must be verified to confirm offers');
  end if;
  if v_req.status <> 'awaiting_company' then
    perform private.fail('OT409', 'This request has already been answered');
  end if;
  if p_decision not in ('confirm', 'dispute') then
    perform private.fail('OT422', 'Decision must be confirm or dispute');
  end if;
  if p_decision = 'confirm' and not (v_fields @> array['candidate_identity', 'position']) then
    perform private.fail('OT422', 'Confirm at least the candidate identity and the position');
  end if;
  if 'compensation' = any (v_fields) and v_req.kind = 'document_confirmation' and not v_req.share_compensation then
    perform private.fail('OT422', 'The candidate did not share compensation for confirmation');
  end if;
  if p_decision = 'dispute' and coalesce(char_length(btrim(p_notes)), 0) < 10 then
    perform private.fail('OT422', 'Explain what is inconsistent (at least 10 characters)');
  end if;

  if v_req.document_id is not null then
    select sha256 into v_sha from public.document_fingerprints where document_id = v_req.document_id;
  end if;
  if p_decision = 'confirm' then
    v_code := 'OTC-' || upper(encode(extensions.gen_random_bytes(8), 'hex'));
  end if;

  insert into public.verification_evidence (
    evidence_type, document_id, verification_request_id, company_id, recorded_by,
    confirmed_fields, document_sha256, notes, confirmation_code
  ) values (
    case when p_decision = 'confirm' then 'company_confirmation'::public.evidence_type
         else 'company_dispute'::public.evidence_type end,
    v_req.document_id, v_req.id, v_req.company_id, v_actor,
    case when p_decision = 'confirm' then v_fields else '{}'::text[] end,
    v_sha, nullif(btrim(p_notes), ''), v_code
  );

  update public.verification_requests
  set status = case when p_decision = 'confirm' then 'confirmed'::public.verification_request_status
                    else 'disputed'::public.verification_request_status end,
      responded_by = v_actor, responded_at = now(), response_notes = nullif(btrim(p_notes), '')
  where id = v_req.id;

  if v_req.kind = 'document_confirmation' then
    update public.offer_documents
    set verification_status = case when p_decision = 'confirm' then 'verified'::public.verification_status
                                   else 'flagged'::public.verification_status end
    where id = v_req.document_id
      and verification_status <> 'rejected'
      and (p_decision = 'confirm' or verification_status <> 'verified');
    select upper(offer_reference) into v_reference from public.extracted_offer_details
    where document_id = v_req.document_id order by version desc limit 1;
  else
    v_reference := upper(v_req.offer_reference);
  end if;

  if p_decision = 'confirm' and v_reference is not null then
    update public.offer_references set status = 'confirmed'
    where company_id = v_req.company_id and upper(reference_code) = v_reference and status = 'issued';
  end if;

  perform private.notify(v_req.requested_by,
    case when p_decision = 'confirm' then 'verification.confirmed' else 'verification.disputed' end,
    case when p_decision = 'confirm' then v_company.name || ' confirmed the offer'
         else v_company.name || ' disputed the offer' end,
    coalesce(nullif(btrim(p_notes), ''), 'The company recorded its response.'),
    case when v_req.kind = 'document_confirmation' then '/app/offers/' || v_req.document_id
         else '/app/hr/verifications' end);
  perform private.log_event(
    case when p_decision = 'confirm' then 'verification.confirmed' else 'verification.disputed' end,
    'verification_request', v_req.id,
    jsonb_build_object('company_id', v_req.company_id, 'document_id', v_req.document_id,
      'kind', v_req.kind, 'confirmed_fields', to_jsonb(v_fields)));
  return v_code;
end;
$$;

-- Public, non-sensitive lookup of a confirmation record (e.g. shared by a candidate with a
-- recruiter). No names or compensation are returned.
create or replace function public.lookup_confirmation(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'found', true,
      'confirmationCode', e.confirmation_code,
      'companyName', c.name,
      'companyDomain', c.email_domain,
      'companyVerified', c.verification_status = 'verified',
      'confirmedFields', to_jsonb(e.confirmed_fields),
      'confirmedAt', e.created_at,
      'documentSha256', e.document_sha256,
      'requestKind', v.kind,
      'currentDocumentStatus', d.verification_status
    )
    from public.verification_evidence e
    join public.companies c on c.id = e.company_id
    left join public.verification_requests v on v.id = e.verification_request_id
    left join public.offer_documents d on d.id = e.document_id
    where e.confirmation_code = upper(btrim(p_code)) and e.evidence_type = 'company_confirmation'
  ), jsonb_build_object('found', false));
$$;
