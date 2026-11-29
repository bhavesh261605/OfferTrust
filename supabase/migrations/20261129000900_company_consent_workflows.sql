-- Company onboarding and membership, offer references, consent-based compensation sharing.

-- ---------------------------------------------------------------------------
-- Companies
-- ---------------------------------------------------------------------------
create or replace function public.register_company(
  p_name text,
  p_email_domain text,
  p_legal_name text default null,
  p_website text default null,
  p_registration_number text default null,
  p_industry text default null,
  p_headquarters text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('company_admin');
  v_id uuid;
begin
  perform private.enforce_rate_limit(v_actor, 'company.register', 5, 86400);
  insert into public.companies (name, legal_name, email_domain, website, registration_number, industry, headquarters, created_by)
  values (btrim(p_name), nullif(btrim(p_legal_name), ''), lower(btrim(p_email_domain)), nullif(btrim(p_website), ''),
          nullif(btrim(p_registration_number), ''), nullif(btrim(p_industry), ''), nullif(btrim(p_headquarters), ''), v_actor)
  returning id into v_id;

  insert into public.company_members (company_id, user_id, member_role, status, decided_by, decided_at)
  values (v_id, v_actor, 'admin', 'active', v_actor, now());

  perform private.log_event('company.registered', 'company', v_id,
    jsonb_build_object('email_domain', lower(btrim(p_email_domain))));
  return v_id;
end;
$$;

create or replace function public.submit_company_verification(
  p_actor uuid,
  p_company_id uuid,
  p_statement text,
  p_evidence_path text default null,
  p_evidence_filename text default null,
  p_evidence_sha256 text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company public.companies;
  v_id uuid;
begin
  if private.role_of(p_actor) is distinct from 'company_admin' or not exists (
    select 1 from public.company_members
    where company_id = p_company_id and user_id = p_actor and member_role = 'admin' and status = 'active'
  ) then
    perform private.fail('OT403', 'Only company administrators can request verification');
  end if;

  select * into v_company from public.companies where id = p_company_id for update;
  if v_company.verification_status in ('verified', 'suspended') then
    perform private.fail('OT409', 'This company cannot be submitted for verification in its current state');
  end if;
  if p_evidence_path is not null and split_part(p_evidence_path, '/', 1) <> p_company_id::text then
    perform private.fail('OT422', 'Evidence must be stored in the company folder');
  end if;

  begin
    insert into public.company_verification_requests (company_id, submitted_by, statement, evidence_path, evidence_filename, evidence_sha256)
    values (p_company_id, p_actor, btrim(p_statement), p_evidence_path, p_evidence_filename, p_evidence_sha256)
    returning id into v_id;
  exception when unique_violation then
    perform private.fail('OT409', 'A verification request is already pending for this company');
  end;

  update public.companies set verification_status = 'pending' where id = p_company_id;

  perform private.notify_moderators('company.verification_submitted', 'Company verification submitted',
    v_company.name || ' submitted verification documents.', '/app/admin/companies');
  perform private.log_event('company.verification_submitted', 'company', p_company_id,
    jsonb_build_object('request_id', v_id, 'evidence_sha256', p_evidence_sha256), p_actor);
  return v_id;
end;
$$;

create or replace function public.review_company_verification(
  p_request_id uuid,
  p_decision public.review_status,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('moderator');
  v_req public.company_verification_requests;
begin
  select * into v_req from public.company_verification_requests where id = p_request_id for update;
  if not found then
    perform private.fail('OT404', 'Verification request not found');
  end if;
  if v_req.status <> 'pending' then
    perform private.fail('OT409', 'This request has already been reviewed');
  end if;
  if p_decision not in ('approved', 'rejected', 'more_info_required') then
    perform private.fail('OT422', 'Invalid decision');
  end if;
  if coalesce(char_length(btrim(p_reason)), 0) < 10 then
    perform private.fail('OT422', 'Provide a reason for the decision (at least 10 characters)');
  end if;

  update public.company_verification_requests
  set status = p_decision, reviewer_id = v_actor, decision_reason = btrim(p_reason), decided_at = now()
  where id = p_request_id;

  begin
    update public.companies
    set verification_status = case p_decision
          when 'approved' then 'verified'::public.company_verification_status
          when 'rejected' then 'rejected'::public.company_verification_status
          else 'unverified'::public.company_verification_status end,
        verified_at = case when p_decision = 'approved' then now() end,
        verified_by = case when p_decision = 'approved' then v_actor end
    where id = v_req.company_id;
  exception when unique_violation then
    perform private.fail('OT409', 'Another verified company already holds this email domain');
  end;

  perform private.notify(v_req.submitted_by, 'company.verification_decided',
    case p_decision when 'approved' then 'Your company is verified'
                    when 'rejected' then 'Company verification was rejected'
                    else 'More information is required for verification' end,
    btrim(p_reason), '/app/company');
  perform private.log_event('company.verification_decided', 'company', v_req.company_id,
    jsonb_build_object('request_id', p_request_id, 'decision', p_decision));
end;
$$;

create or replace function public.request_company_membership(p_company_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('hr');
  v_id uuid;
begin
  if not exists (select 1 from public.companies where id = p_company_id and verification_status = 'verified') then
    perform private.fail('OT409', 'You can only join verified companies');
  end if;

  insert into public.company_members (company_id, user_id, member_role, status)
  values (p_company_id, v_actor, 'hr', 'pending')
  on conflict (company_id, user_id) do update
    set status = 'pending', decided_by = null, decided_at = null
    where public.company_members.status in ('rejected', 'removed')
  returning id into v_id;

  if v_id is null then
    perform private.fail('OT409', 'You already have an active membership or a pending request');
  end if;

  perform private.notify_company_admins(p_company_id, 'company.membership_requested', 'New HR membership request',
    (select full_name from public.profiles where id = v_actor) || ' asked to join your company.', '/app/company/members');
  perform private.log_event('company.membership_requested', 'company_member', v_id,
    jsonb_build_object('company_id', p_company_id));
  return v_id;
end;
$$;

create or replace function public.decide_company_membership(p_member_id uuid, p_approve boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('company_admin');
  v_member public.company_members;
begin
  select * into v_member from public.company_members where id = p_member_id for update;
  if not found or not private.is_company_admin(v_member.company_id) then
    perform private.fail('OT404', 'Membership not found');
  end if;
  if v_member.status <> 'pending' then
    perform private.fail('OT409', 'This membership request has already been decided');
  end if;

  update public.company_members
  set status = case when p_approve then 'active'::public.membership_status else 'rejected'::public.membership_status end,
      decided_by = v_actor, decided_at = now()
  where id = p_member_id;

  perform private.notify(v_member.user_id, 'company.membership_decided',
    case when p_approve then 'Your company membership was approved' else 'Your company membership was declined' end,
    (select name from public.companies where id = v_member.company_id), '/app/hr/company');
  perform private.log_event('company.membership_decided', 'company_member', p_member_id,
    jsonb_build_object('company_id', v_member.company_id, 'approved', p_approve));
end;
$$;

create or replace function public.remove_company_member(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.company_members;
begin
  perform private.require_role('company_admin');
  select * into v_member from public.company_members where id = p_member_id for update;
  if not found or not private.is_company_admin(v_member.company_id) then
    perform private.fail('OT404', 'Membership not found');
  end if;
  if v_member.member_role = 'admin' then
    perform private.fail('OT409', 'Company administrators cannot be removed here');
  end if;
  if v_member.status <> 'active' then
    perform private.fail('OT409', 'Only active members can be removed');
  end if;

  update public.company_members set status = 'removed', decided_by = auth.uid(), decided_at = now()
  where id = p_member_id;

  perform private.notify(v_member.user_id, 'company.member_removed', 'You were removed from a company',
    (select name from public.companies where id = v_member.company_id), '/app/hr/company');
  perform private.log_event('company.member_removed', 'company_member', p_member_id,
    jsonb_build_object('company_id', v_member.company_id));
end;
$$;

create or replace function public.issue_offer_reference(
  p_company_id uuid,
  p_candidate_name text,
  p_candidate_email text,
  p_job_title text,
  p_issue_date date,
  p_department text default null,
  p_annual_ctc numeric default null,
  p_currency text default 'INR'
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('company_admin');
  v_id uuid;
  v_code text;
begin
  if not private.is_company_admin(p_company_id) then
    perform private.fail('OT403', 'Only administrators of this company can issue references');
  end if;
  if not exists (select 1 from public.companies where id = p_company_id and verification_status = 'verified') then
    perform private.fail('OT409', 'Your company must be verified before issuing offer references');
  end if;
  perform private.enforce_rate_limit(v_actor, 'offer_reference.issue', 200, 3600);

  v_code := 'OFR-' || upper(encode(extensions.gen_random_bytes(5), 'hex'));
  insert into public.offer_references (company_id, reference_code, candidate_name, candidate_email, job_title,
    department, issue_date, annual_ctc, currency, issued_by)
  values (p_company_id, v_code, btrim(p_candidate_name), lower(btrim(p_candidate_email)), btrim(p_job_title),
    nullif(btrim(p_department), ''), p_issue_date, p_annual_ctc, upper(coalesce(p_currency, 'INR')), v_actor)
  returning id into v_id;

  perform private.log_event('offer_reference.issued', 'offer_reference', v_id,
    jsonb_build_object('company_id', p_company_id, 'reference_code', v_code));
  return jsonb_build_object('id', v_id, 'referenceCode', v_code);
end;
$$;

create or replace function public.revoke_offer_reference(p_reference_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref public.offer_references;
begin
  perform private.require_role('company_admin');
  select * into v_ref from public.offer_references where id = p_reference_id for update;
  if not found or not private.is_company_admin(v_ref.company_id) then
    perform private.fail('OT404', 'Offer reference not found');
  end if;
  if v_ref.status = 'revoked' then
    perform private.fail('OT409', 'This reference is already revoked');
  end if;
  update public.offer_references set status = 'revoked' where id = p_reference_id;
  perform private.log_event('offer_reference.revoked', 'offer_reference', p_reference_id,
    jsonb_build_object('company_id', v_ref.company_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Consent-based compensation sharing
-- ---------------------------------------------------------------------------
create or replace function public.create_consent_request(
  p_company_id uuid,
  p_candidate_email text,
  p_fields public.compensation_field[],
  p_purpose text,
  p_duration_days integer
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('hr');
  v_candidate uuid;
  v_fields public.compensation_field[];
  v_id uuid;
begin
  if not exists (
    select 1 from public.company_members m join public.companies c on c.id = m.company_id
    where m.company_id = p_company_id and m.user_id = v_actor and m.status = 'active'
      and c.verification_status = 'verified'
  ) then
    perform private.fail('OT403', 'You must be an active member of a verified company to request access');
  end if;
  perform private.enforce_rate_limit(v_actor, 'consent.request', 30, 3600);

  select array_agg(distinct f order by f) into v_fields from unnest(p_fields) f;
  if coalesce(cardinality(v_fields), 0) = 0 then
    perform private.fail('OT422', 'Select at least one field');
  end if;
  if p_duration_days is null or p_duration_days < 1 or p_duration_days > 90 then
    perform private.fail('OT422', 'Duration must be between 1 and 90 days');
  end if;
  if coalesce(char_length(btrim(p_purpose)), 0) < 10 then
    perform private.fail('OT422', 'Describe the purpose of the request (at least 10 characters)');
  end if;

  select id into v_candidate from public.profiles
  where lower(email) = lower(btrim(p_candidate_email)) and role = 'candidate' and status = 'active';
  if v_candidate is null then
    perform private.fail('OT404', 'No active candidate account matches this email');
  end if;

  begin
    insert into public.consent_requests (hr_user_id, company_id, candidate_id, requested_fields, purpose, requested_duration_days)
    values (v_actor, p_company_id, v_candidate, v_fields, btrim(p_purpose), p_duration_days)
    returning id into v_id;
  exception when unique_violation then
    perform private.fail('OT409', 'You already have a pending request for this candidate');
  end;

  perform private.notify(v_candidate, 'consent.requested', 'Compensation access request',
    format('%s (%s) asked to view %s compensation field(s). Purpose: %s',
      (select full_name from public.profiles where id = v_actor),
      (select name from public.companies where id = p_company_id),
      cardinality(v_fields), left(btrim(p_purpose), 200)),
    '/app/sharing');
  perform private.log_event('consent.requested', 'consent_request', v_id,
    jsonb_build_object('candidate_id', v_candidate, 'company_id', p_company_id, 'fields', to_jsonb(v_fields),
      'duration_days', p_duration_days));
  return v_id;
end;
$$;

create or replace function public.cancel_consent_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('hr');
begin
  update public.consent_requests set status = 'cancelled'
  where id = p_request_id and hr_user_id = v_actor and status = 'pending';
  if not found then
    perform private.fail('OT409', 'Only your pending requests can be cancelled');
  end if;
  perform private.log_event('consent.cancelled', 'consent_request', p_request_id);
end;
$$;

create or replace function public.respond_to_consent_request(
  p_request_id uuid,
  p_approve boolean,
  p_fields public.compensation_field[] default null,
  p_duration_days integer default null,
  p_compensation_record_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('candidate');
  v_req public.consent_requests;
  v_fields public.compensation_field[];
  v_days integer;
  v_permission uuid;
  v_expires timestamptz;
begin
  select * into v_req from public.consent_requests where id = p_request_id for update;
  if not found or v_req.candidate_id <> v_actor then
    perform private.fail('OT404', 'Request not found');
  end if;
  if v_req.status <> 'pending' then
    perform private.fail('OT409', 'This request has already been answered');
  end if;

  if not p_approve then
    update public.consent_requests set status = 'rejected', responded_at = now() where id = p_request_id;
    perform private.notify(v_req.hr_user_id, 'consent.rejected', 'Compensation access declined',
      'The candidate declined your request.', '/app/sharing');
    perform private.log_event('consent.rejected', 'consent_request', p_request_id,
      jsonb_build_object('hr_user_id', v_req.hr_user_id));
    return null;
  end if;

  select array_agg(distinct f order by f) into v_fields from unnest(p_fields) f;
  if coalesce(cardinality(v_fields), 0) = 0 then
    perform private.fail('OT422', 'Select at least one field to share');
  end if;
  if not (v_fields <@ v_req.requested_fields) then
    perform private.fail('OT422', 'You can only share fields that were requested');
  end if;
  v_days := coalesce(p_duration_days, v_req.requested_duration_days);
  if v_days < 1 or v_days > v_req.requested_duration_days then
    perform private.fail('OT422', format('Duration must be between 1 and %s days', v_req.requested_duration_days));
  end if;
  if p_compensation_record_id is null or not exists (
    select 1 from public.compensation_records where id = p_compensation_record_id and candidate_id = v_actor
  ) then
    perform private.fail('OT422', 'Choose one of your compensation records to share');
  end if;

  v_expires := now() + make_interval(days => v_days);
  insert into public.consent_permissions (consent_request_id, candidate_id, hr_user_id, company_id,
    compensation_record_id, granted_fields, purpose, expires_at)
  values (p_request_id, v_actor, v_req.hr_user_id, v_req.company_id, p_compensation_record_id,
    v_fields, v_req.purpose, v_expires)
  returning id into v_permission;

  update public.consent_requests set status = 'approved', responded_at = now() where id = p_request_id;

  perform private.notify(v_req.hr_user_id, 'consent.approved', 'Compensation access approved',
    format('The candidate shared %s field(s) until %s.', cardinality(v_fields), to_char(v_expires, 'DD Mon YYYY')),
    '/app/sharing');
  perform private.log_event('consent.approved', 'consent_permission', v_permission,
    jsonb_build_object('request_id', p_request_id, 'fields', to_jsonb(v_fields), 'expires_at', v_expires));
  return v_permission;
end;
$$;

create or replace function public.revoke_consent_permission(p_permission_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('candidate');
  v_perm public.consent_permissions;
begin
  select * into v_perm from public.consent_permissions where id = p_permission_id for update;
  if not found or v_perm.candidate_id <> v_actor then
    perform private.fail('OT404', 'Permission not found');
  end if;
  if v_perm.revoked_at is not null then
    perform private.fail('OT409', 'This permission is already revoked');
  end if;

  update public.consent_permissions set revoked_at = now(), revoked_reason = nullif(btrim(p_reason), '')
  where id = p_permission_id;

  perform private.notify(v_perm.hr_user_id, 'consent.revoked', 'Compensation access revoked',
    'The candidate revoked your access. Further requests will be denied.', '/app/sharing');
  perform private.log_event('consent.revoked', 'consent_permission', p_permission_id,
    jsonb_build_object('hr_user_id', v_perm.hr_user_id));
end;
$$;

-- The only path by which HR can read compensation. Evaluated on every call: grantee,
-- membership, revocation and expiry. Denials are logged and returned (not raised) so the
-- access log entry is committed.
create or replace function public.access_shared_compensation(p_permission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('hr');
  v_perm public.consent_permissions;
  v_record public.compensation_records;
  v_all jsonb;
  v_data jsonb;
  v_outcome public.access_outcome;
  v_doc_status text;
begin
  perform private.enforce_rate_limit(v_actor, 'compensation.access', 60, 3600);
  select * into v_perm from public.consent_permissions where id = p_permission_id;

  v_outcome := case
    when v_perm.id is null then 'denied_not_found'
    when v_perm.hr_user_id <> v_actor then 'denied_not_grantee'
    when not exists (
      select 1 from public.company_members m
      where m.company_id = v_perm.company_id and m.user_id = v_actor and m.status = 'active'
    ) then 'denied_not_grantee'
    when v_perm.revoked_at is not null then 'denied_revoked'
    when v_perm.expires_at <= now() then 'denied_expired'
    else 'granted'
  end::public.access_outcome;

  if v_outcome <> 'granted' then
    insert into public.compensation_access_logs (permission_id, accessor_id, candidate_id, compensation_record_id, outcome)
    values (v_perm.id, v_actor, v_perm.candidate_id, v_perm.compensation_record_id, v_outcome);
    perform private.log_event('compensation.access_denied', 'consent_permission', v_perm.id,
      jsonb_build_object('outcome', v_outcome));
    return jsonb_build_object('status', 'denied', 'reason', case v_outcome
      when 'denied_revoked' then 'revoked'
      when 'denied_expired' then 'expired'
      else 'not_found' end);
  end if;

  select * into v_record from public.compensation_records where id = v_perm.compensation_record_id;
  select d.verification_status::text into v_doc_status from public.offer_documents d where d.id = v_record.document_id;

  v_all := jsonb_build_object(
    'total_ctc', v_record.total_ctc,
    'fixed_compensation', v_record.fixed_compensation,
    'variable_compensation', v_record.variable_compensation,
    'joining_bonus', v_record.joining_bonus,
    'annual_bonus', v_record.annual_bonus,
    'job_title', v_record.job_title,
    'company', v_record.company_name,
    'location', v_record.location,
    'verification_status', coalesce(v_doc_status, 'unverified')
  );
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_data
  from jsonb_each(v_all) where key = any (v_perm.granted_fields::text[]);

  insert into public.compensation_access_logs (permission_id, accessor_id, candidate_id, compensation_record_id, outcome, fields_returned)
  values (v_perm.id, v_actor, v_perm.candidate_id, v_perm.compensation_record_id, 'granted', v_perm.granted_fields);
  perform private.log_event('compensation.accessed', 'consent_permission', v_perm.id,
    jsonb_build_object('fields', to_jsonb(v_perm.granted_fields)));

  return jsonb_build_object(
    'status', 'granted',
    'fields', v_data,
    'currency', case when v_perm.granted_fields && array['total_ctc', 'fixed_compensation', 'variable_compensation',
      'joining_bonus', 'annual_bonus']::public.compensation_field[] then v_record.currency end,
    'purpose', v_perm.purpose,
    'expiresAt', v_perm.expires_at,
    'candidateName', (select full_name from public.profiles where id = v_perm.candidate_id)
  );
end;
$$;
