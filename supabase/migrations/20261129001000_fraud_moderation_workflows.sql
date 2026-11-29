-- Fraud reporting, investigation, registry publication, appeals, moderation, metrics.

create or replace function private.add_case_event(
  p_report uuid, p_action public.investigation_action, p_visibility public.event_visibility,
  p_from public.fraud_case_status, p_to public.fraud_case_status, p_notes text
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.fraud_investigations (report_id, actor_id, actor_role, action, visibility, from_status, to_status, notes)
  values (p_report, auth.uid(), private.role_of(auth.uid()), p_action, p_visibility, p_from, p_to, p_notes);
$$;

-- Personal-data guard for anything shown publicly in the registry.
create or replace function private.assert_public_safe(p_text text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_text ~ '[^\s@]+@[^\s@]+' or p_text ~ '\+?\d[\d\s-]{8,}\d' then
    perform private.fail('OT422', 'Public registry text must not contain email addresses or phone numbers');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reporting
-- ---------------------------------------------------------------------------
create or replace function public.submit_fraud_report(
  p_entity_type public.fraud_entity_type,
  p_entity_reference text,
  p_category public.fraud_category,
  p_title text,
  p_description text,
  p_related_document_id uuid default null,
  p_related_company_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('candidate', 'hr', 'company_admin', 'moderator');
  v_id uuid;
  v_case text;
begin
  perform private.enforce_rate_limit(v_actor, 'fraud.report', 10, 3600);
  if p_entity_type = 'offer_document' and p_related_document_id is null then
    perform private.fail('OT422', 'Select the offer document you are reporting');
  end if;
  if p_related_document_id is not null
     and not (private.owns_document(p_related_document_id) or private.is_moderator()) then
    perform private.fail('OT403', 'You can only attach offer documents that you uploaded');
  end if;
  if p_related_company_id is not null and not exists (select 1 from public.companies where id = p_related_company_id) then
    perform private.fail('OT422', 'Company not found');
  end if;

  insert into public.fraud_reports (reporter_id, entity_type, entity_reference, related_document_id,
    related_company_id, category, title, description)
  values (v_actor, p_entity_type, btrim(p_entity_reference), p_related_document_id, p_related_company_id,
    p_category, btrim(p_title), btrim(p_description))
  returning id, case_number into v_id, v_case;

  perform private.add_case_event(v_id, 'submitted', 'parties', null, 'submitted', null);
  perform private.notify(v_actor, 'fraud.report_received', 'Report ' || v_case || ' received',
    'A moderator will review your report. Reports are allegations until an investigation substantiates them.',
    '/app/reports/' || v_id);
  perform private.notify_moderators('fraud.report_submitted', 'New fraud report ' || v_case, btrim(p_title),
    '/app/admin/cases/' || v_id);
  perform private.log_event('fraud.report_submitted', 'fraud_report', v_id,
    jsonb_build_object('case_number', v_case, 'category', p_category, 'entity_type', p_entity_type));
  return jsonb_build_object('id', v_id, 'caseNumber', v_case);
end;
$$;

create or replace function public.register_fraud_evidence(
  p_actor uuid,
  p_report_id uuid,
  p_evidence_id uuid,
  p_storage_path text,
  p_filename text,
  p_mime_type text,
  p_size_bytes integer,
  p_sha256 text,
  p_description text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := private.role_of(p_actor);
  v_report public.fraud_reports;
begin
  if v_role is null then
    perform private.fail('OT403', 'Your account is not active');
  end if;
  select * into v_report from public.fraud_reports where id = p_report_id for update;
  if not found or not (v_report.reporter_id = p_actor or v_role = 'moderator') then
    perform private.fail('OT404', 'Case not found');
  end if;
  if v_report.status not in ('submitted', 'under_review', 'additional_evidence_required', 'appealed') then
    perform private.fail('OT409', 'Evidence can no longer be added to this case');
  end if;
  if split_part(p_storage_path, '/', 1) <> p_report_id::text then
    perform private.fail('OT422', 'Evidence must be stored in the case folder');
  end if;
  if (select count(*) from public.fraud_evidence where report_id = p_report_id) >= 20 then
    perform private.fail('OT409', 'A case can hold at most 20 evidence files');
  end if;

  insert into public.fraud_evidence (id, report_id, uploaded_by, storage_path, original_filename, mime_type, size_bytes, sha256, description)
  values (p_evidence_id, p_report_id, p_actor, p_storage_path, p_filename, p_mime_type, p_size_bytes, p_sha256,
    nullif(btrim(p_description), ''));

  insert into public.fraud_investigations (report_id, actor_id, actor_role, action, visibility, notes)
  values (p_report_id, p_actor, v_role, 'evidence_added', 'parties',
    format('%s (SHA-256 %s…)', p_filename, left(p_sha256, 12)));

  if v_report.status = 'additional_evidence_required' and p_actor = v_report.reporter_id then
    update public.fraud_reports set status = 'under_review' where id = p_report_id;
    insert into public.fraud_investigations (report_id, actor_id, actor_role, action, visibility, from_status, to_status, notes)
    values (p_report_id, p_actor, v_role, 'status_changed', 'parties', 'additional_evidence_required', 'under_review',
      'Reporter supplied additional evidence');
  end if;

  if v_report.assigned_moderator_id is not null and v_report.assigned_moderator_id <> p_actor then
    perform private.notify(v_report.assigned_moderator_id, 'fraud.evidence_added',
      'New evidence on ' || v_report.case_number, p_filename, '/app/admin/cases/' || p_report_id);
  end if;
  perform private.log_event('fraud.evidence_uploaded', 'fraud_report', p_report_id,
    jsonb_build_object('evidence_id', p_evidence_id, 'sha256', p_sha256), p_actor);
  return p_evidence_id;
end;
$$;

-- Reports concerning a company, for its administrators. The reporter's identity is withheld.
create or replace function public.get_company_cases(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('company_admin');
  if not private.is_company_admin(p_company_id) then
    perform private.fail('OT403', 'Only administrators of this company can view its cases');
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'caseNumber', r.case_number, 'category', r.category, 'entityType', r.entity_type,
      'entityReference', r.entity_reference, 'title', r.title, 'description', r.description,
      'status', r.status, 'createdAt', r.created_at, 'decisionSummary', r.decision_summary,
      'registryStatus', (select g.status from public.fraud_registry g where g.report_id = r.id)
    ) order by r.created_at desc)
    from public.fraud_reports r
    where r.related_company_id = p_company_id and r.status <> 'submitted'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.respond_to_fraud_case(p_report_id uuid, p_response text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('company_admin');
  v_report public.fraud_reports;
begin
  select * into v_report from public.fraud_reports where id = p_report_id;
  if not found or v_report.related_company_id is null or not private.is_company_admin(v_report.related_company_id) then
    perform private.fail('OT404', 'Case not found');
  end if;
  if v_report.status in ('submitted', 'closed') then
    perform private.fail('OT409', 'Responses are accepted while a case is under review or decided');
  end if;
  if char_length(btrim(coalesce(p_response, ''))) not between 20 and 3000 then
    perform private.fail('OT422', 'Responses must be between 20 and 3000 characters');
  end if;
  perform private.enforce_rate_limit(v_actor, 'fraud.party_response', 10, 3600);

  perform private.add_case_event(p_report_id, 'party_response', 'parties', null, null, btrim(p_response));
  if v_report.assigned_moderator_id is not null then
    perform private.notify(v_report.assigned_moderator_id, 'fraud.party_response',
      'Company responded on ' || v_report.case_number, null, '/app/admin/cases/' || p_report_id);
  else
    perform private.notify_moderators('fraud.party_response', 'Company responded on ' || v_report.case_number,
      null, '/app/admin/cases/' || p_report_id);
  end if;
  perform private.log_event('fraud.party_response', 'fraud_report', p_report_id,
    jsonb_build_object('company_id', v_report.related_company_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Investigation (moderators)
-- ---------------------------------------------------------------------------
create or replace function public.assign_fraud_case(p_report_id uuid, p_moderator_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.fraud_reports;
begin
  perform private.require_role('moderator');
  if private.role_of(p_moderator_id) is distinct from 'moderator' then
    perform private.fail('OT422', 'Cases can only be assigned to active moderators');
  end if;
  select * into v_report from public.fraud_reports where id = p_report_id for update;
  if not found then
    perform private.fail('OT404', 'Case not found');
  end if;
  if v_report.status = 'closed' then
    perform private.fail('OT409', 'Closed cases cannot be reassigned');
  end if;

  update public.fraud_reports
  set assigned_moderator_id = p_moderator_id,
      status = case when status = 'submitted' then 'under_review'::public.fraud_case_status else status end
  where id = p_report_id;

  perform private.add_case_event(p_report_id, 'assigned', 'internal', null, null,
    'Assigned to ' || (select full_name from public.profiles where id = p_moderator_id));
  if v_report.status = 'submitted' then
    perform private.add_case_event(p_report_id, 'status_changed', 'parties', 'submitted', 'under_review',
      'A moderator has started reviewing this case.');
    perform private.notify(v_report.reporter_id, 'fraud.under_review', v_report.case_number || ' is under review',
      null, '/app/reports/' || p_report_id);
    if v_report.related_company_id is not null then
      perform private.notify_company_admins(v_report.related_company_id, 'fraud.company_case',
        'A report concerning your company is under review',
        'You can review the allegation and submit a response.', '/app/company/reports');
    end if;
  end if;
  if p_moderator_id <> auth.uid() then
    perform private.notify(p_moderator_id, 'fraud.assigned', v_report.case_number || ' assigned to you',
      v_report.title, '/app/admin/cases/' || p_report_id);
  end if;
  perform private.log_event('fraud.case_assigned', 'fraud_report', p_report_id,
    jsonb_build_object('moderator_id', p_moderator_id));
end;
$$;

create or replace function public.transition_fraud_case(
  p_report_id uuid,
  p_to_status public.fraud_case_status,
  p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('moderator');
  v_report public.fraud_reports;
  v_is_decision boolean := p_to_status in ('substantiated', 'unsubstantiated', 'inconclusive');
begin
  select * into v_report from public.fraud_reports where id = p_report_id for update;
  if not found then
    perform private.fail('OT404', 'Case not found');
  end if;
  if v_report.status = 'appealed' then
    perform private.fail('OT409', 'Resolve the pending appeal to change this case');
  end if;
  if p_to_status = 'appealed' then
    perform private.fail('OT422', 'Appeals can only be opened by the parties');
  end if;
  if v_report.status = p_to_status or not private.fraud_transition_allowed(v_report.status, p_to_status) then
    perform private.fail('OT409', format('A case cannot move from %s to %s', v_report.status, p_to_status));
  end if;
  if v_is_decision and coalesce(char_length(btrim(p_reason)), 0) < 20 then
    perform private.fail('OT422', 'Decisions require a documented reason of at least 20 characters');
  elsif coalesce(char_length(btrim(p_reason)), 0) < 10 then
    perform private.fail('OT422', 'Provide a reason of at least 10 characters');
  end if;
  if p_to_status = 'substantiated' and v_report.related_document_id is null
     and not exists (select 1 from public.fraud_evidence where report_id = p_report_id) then
    perform private.fail('OT409', 'A finding can only be substantiated with evidence on file');
  end if;

  update public.fraud_reports
  set status = p_to_status,
      assigned_moderator_id = coalesce(assigned_moderator_id, v_actor),
      decision_summary = case when v_is_decision then btrim(p_reason) else decision_summary end,
      decided_by = case when v_is_decision then v_actor else decided_by end,
      decided_at = case when v_is_decision then now() else decided_at end
  where id = p_report_id;

  perform private.add_case_event(p_report_id,
    case when p_to_status = 'additional_evidence_required' then 'evidence_requested'::public.investigation_action
         else 'status_changed'::public.investigation_action end,
    'parties', v_report.status, p_to_status, btrim(p_reason));
  perform private.notify(v_report.reporter_id, 'fraud.status_changed',
    v_report.case_number || ': ' || replace(p_to_status::text, '_', ' '), left(btrim(p_reason), 300),
    '/app/reports/' || p_report_id);
  if v_report.related_company_id is not null and (v_is_decision or p_to_status = 'under_review') then
    perform private.notify_company_admins(v_report.related_company_id, 'fraud.company_case',
      'Update on a case concerning your company', v_report.case_number || ': ' || replace(p_to_status::text, '_', ' '),
      '/app/company/reports');
  end if;
  perform private.log_event('fraud.case_status_changed', 'fraud_report', p_report_id,
    jsonb_build_object('from', v_report.status, 'to', p_to_status));
end;
$$;

create or replace function public.add_case_note(
  p_report_id uuid, p_note text, p_visibility public.event_visibility default 'internal'
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_role('moderator');
  if not exists (select 1 from public.fraud_reports where id = p_report_id) then
    perform private.fail('OT404', 'Case not found');
  end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 3 and 3000 then
    perform private.fail('OT422', 'Notes must be between 3 and 3000 characters');
  end if;
  perform private.add_case_event(p_report_id, 'note', p_visibility, null, null, btrim(p_note));
  perform private.log_event('fraud.case_note_added', 'fraud_report', p_report_id,
    jsonb_build_object('visibility', p_visibility));
end;
$$;

-- ---------------------------------------------------------------------------
-- Registry
-- ---------------------------------------------------------------------------
create or replace function public.publish_registry_entry(
  p_report_id uuid,
  p_public_entity_reference text,
  p_finding_summary text,
  p_evidence_ids uuid[]
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('moderator');
  v_report public.fraud_reports;
  v_refs text[];
  v_id uuid;
begin
  select * into v_report from public.fraud_reports where id = p_report_id for update;
  if not found then
    perform private.fail('OT404', 'Case not found');
  end if;
  if v_report.status <> 'substantiated' then
    perform private.fail('OT409', 'Only substantiated findings can be published');
  end if;
  if exists (select 1 from public.fraud_registry where report_id = p_report_id) then
    perform private.fail('OT409', 'This case already has a registry entry');
  end if;
  perform private.assert_public_safe(p_public_entity_reference);
  perform private.assert_public_safe(p_finding_summary);

  select array_agg('evidence-sha256:' || left(e.sha256, 16) order by e.created_at) into v_refs
  from public.fraud_evidence e
  where e.report_id = p_report_id and e.id = any (coalesce(p_evidence_ids, '{}'));
  if v_report.related_document_id is not null then
    v_refs := coalesce(v_refs, '{}') || (
      select array_agg('document-sha256:' || left(f.sha256, 16))
      from public.document_fingerprints f where f.document_id = v_report.related_document_id
    );
  end if;
  if coalesce(cardinality(v_refs), 0) = 0 then
    perform private.fail('OT422', 'Select at least one evidence item to reference');
  end if;

  insert into public.fraud_registry (report_id, case_number, entity_type, public_entity_reference, category,
    finding_summary, evidence_references, investigated_at, reviewer_id)
  values (p_report_id, v_report.case_number, v_report.entity_type, btrim(p_public_entity_reference),
    v_report.category, btrim(p_finding_summary), v_refs, coalesce(v_report.decided_at, now()), v_actor)
  returning id into v_id;

  perform private.add_case_event(p_report_id, 'registry_published', 'parties', null, null,
    'Substantiated finding published to the verified fraud registry.');
  perform private.notify(v_report.reporter_id, 'registry.published', v_report.case_number || ' published to the registry',
    null, '/registry/' || v_report.case_number);
  if v_report.related_company_id is not null then
    perform private.notify_company_admins(v_report.related_company_id, 'registry.published',
      'A finding concerning your company was published', 'You may appeal this decision.', '/app/company/reports');
  end if;
  perform private.log_event('registry.published', 'fraud_registry', v_id,
    jsonb_build_object('report_id', p_report_id, 'case_number', v_report.case_number));
  return v_id;
end;
$$;

create or replace function public.correct_registry_entry(
  p_registry_id uuid, p_public_entity_reference text, p_finding_summary text, p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.fraud_registry;
begin
  perform private.require_role('moderator');
  select * into v_entry from public.fraud_registry where id = p_registry_id for update;
  if not found then
    perform private.fail('OT404', 'Registry entry not found');
  end if;
  if v_entry.status = 'withdrawn' then
    perform private.fail('OT409', 'Withdrawn entries cannot be corrected');
  end if;
  if coalesce(char_length(btrim(p_reason)), 0) < 10 then
    perform private.fail('OT422', 'Provide a reason for the correction');
  end if;
  perform private.assert_public_safe(p_public_entity_reference);
  perform private.assert_public_safe(p_finding_summary);

  update public.fraud_registry
  set public_entity_reference = btrim(p_public_entity_reference), finding_summary = btrim(p_finding_summary)
  where id = p_registry_id;
  perform private.add_case_event(v_entry.report_id, 'registry_corrected', 'parties', null, null, btrim(p_reason));
  perform private.log_event('registry.corrected', 'fraud_registry', p_registry_id,
    jsonb_build_object('reason', btrim(p_reason)));
end;
$$;

create or replace function public.withdraw_registry_entry(p_registry_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.fraud_registry;
begin
  perform private.require_role('moderator');
  select * into v_entry from public.fraud_registry where id = p_registry_id for update;
  if not found then
    perform private.fail('OT404', 'Registry entry not found');
  end if;
  if v_entry.status = 'withdrawn' then
    perform private.fail('OT409', 'This entry is already withdrawn');
  end if;
  if coalesce(char_length(btrim(p_reason)), 0) < 20 then
    perform private.fail('OT422', 'Withdrawals require a reason of at least 20 characters');
  end if;
  update public.fraud_registry set status = 'withdrawn' where id = p_registry_id;
  perform private.add_case_event(v_entry.report_id, 'registry_withdrawn', 'parties', null, null, btrim(p_reason));
  perform private.log_event('registry.withdrawn', 'fraud_registry', p_registry_id,
    jsonb_build_object('reason', btrim(p_reason)));
end;
$$;

-- ---------------------------------------------------------------------------
-- Appeals
-- ---------------------------------------------------------------------------
create or replace function public.submit_fraud_appeal(p_report_id uuid, p_grounds text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('candidate', 'hr', 'company_admin');
  v_report public.fraud_reports;
  v_registry uuid;
  v_id uuid;
begin
  select * into v_report from public.fraud_reports where id = p_report_id for update;
  if not found then
    perform private.fail('OT404', 'Case not found');
  end if;
  if not (
    (v_report.reporter_id = v_actor and v_report.status in ('unsubstantiated', 'inconclusive'))
    or (v_report.related_company_id is not null and private.is_company_admin(v_report.related_company_id)
        and v_report.status = 'substantiated')
  ) then
    perform private.fail('OT403', 'You are not eligible to appeal this decision');
  end if;
  if coalesce(char_length(btrim(p_grounds)), 0) < 20 then
    perform private.fail('OT422', 'Describe the grounds for appeal (at least 20 characters)');
  end if;
  perform private.enforce_rate_limit(v_actor, 'fraud.appeal', 5, 86400);

  select id into v_registry from public.fraud_registry where report_id = p_report_id;
  begin
    insert into public.fraud_appeals (report_id, registry_id, appellant_id, original_status, grounds)
    values (p_report_id, v_registry, v_actor, v_report.status, btrim(p_grounds))
    returning id into v_id;
  exception when unique_violation then
    perform private.fail('OT409', 'An appeal is already pending for this case');
  end;

  update public.fraud_reports set status = 'appealed' where id = p_report_id;
  if v_registry is not null then
    update public.fraud_registry
    set appeal_status = 'pending',
        status = case when status = 'published' then 'under_appeal'::public.registry_status else status end
    where id = v_registry;
  end if;

  perform private.add_case_event(p_report_id, 'appeal_submitted', 'parties', v_report.status, 'appealed', btrim(p_grounds));
  perform private.notify_moderators('fraud.appeal_submitted', 'Appeal submitted on ' || v_report.case_number, null,
    '/app/admin/cases/' || p_report_id);
  perform private.log_event('fraud.appeal_submitted', 'fraud_appeal', v_id,
    jsonb_build_object('report_id', p_report_id, 'original_status', v_report.status));
  return v_id;
end;
$$;

create or replace function public.decide_fraud_appeal(
  p_appeal_id uuid,
  p_overturn boolean,
  p_reason text,
  p_new_status public.fraud_case_status default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('moderator');
  v_appeal public.fraud_appeals;
  v_report public.fraud_reports;
  v_new public.fraud_case_status;
begin
  select * into v_appeal from public.fraud_appeals where id = p_appeal_id for update;
  if not found then
    perform private.fail('OT404', 'Appeal not found');
  end if;
  if v_appeal.status <> 'pending' then
    perform private.fail('OT409', 'This appeal has already been decided');
  end if;
  select * into v_report from public.fraud_reports where id = v_appeal.report_id for update;
  if v_report.decided_by = v_actor then
    perform private.fail('OT403', 'Appeals must be reviewed by a different moderator than the original decision maker');
  end if;
  if coalesce(char_length(btrim(p_reason)), 0) < 20 then
    perform private.fail('OT422', 'Appeal decisions require a reason of at least 20 characters');
  end if;

  if p_overturn then
    if p_new_status is null or p_new_status not in ('substantiated', 'unsubstantiated', 'inconclusive')
       or p_new_status = v_appeal.original_status then
      perform private.fail('OT422', 'Choose the corrected outcome for an overturned decision');
    end if;
    v_new := p_new_status;
  else
    v_new := v_appeal.original_status;
  end if;

  update public.fraud_appeals
  set status = case when p_overturn then 'decision_overturned'::public.appeal_status
                    else 'decision_upheld'::public.appeal_status end,
      decision_reason = btrim(p_reason), decided_by = v_actor, decided_at = now()
  where id = p_appeal_id;

  update public.fraud_reports
  set status = v_new,
      decision_summary = case when p_overturn then btrim(p_reason) else decision_summary end,
      decided_by = case when p_overturn then v_actor else decided_by end,
      decided_at = case when p_overturn then now() else decided_at end
  where id = v_report.id;

  if v_appeal.registry_id is not null then
    update public.fraud_registry
    set appeal_status = case when p_overturn then 'decision_overturned'::public.appeal_status
                             else 'decision_upheld'::public.appeal_status end,
        status = case
          when p_overturn and v_new <> 'substantiated' then 'withdrawn'::public.registry_status
          when status = 'under_appeal' then 'published'::public.registry_status
          else status end
    where id = v_appeal.registry_id;
  end if;

  perform private.add_case_event(v_report.id, 'appeal_decided', 'parties', 'appealed', v_new,
    case when p_overturn then 'Appeal upheld; decision overturned. ' else 'Appeal dismissed; decision upheld. ' end
    || btrim(p_reason));
  perform private.notify(v_appeal.appellant_id, 'fraud.appeal_decided', 'Appeal decided on ' || v_report.case_number,
    case when p_overturn then 'The original decision was overturned.' else 'The original decision was upheld.' end,
    case when v_appeal.appellant_id = v_report.reporter_id then '/app/reports/' || v_report.id else '/app/company/reports' end);
  if v_report.reporter_id <> v_appeal.appellant_id then
    perform private.notify(v_report.reporter_id, 'fraud.appeal_decided', 'Appeal decided on ' || v_report.case_number,
      null, '/app/reports/' || v_report.id);
  end if;
  perform private.log_event('fraud.appeal_decided', 'fraud_appeal', p_appeal_id,
    jsonb_build_object('report_id', v_report.id, 'overturned', p_overturn, 'new_status', v_new));
end;
$$;

-- ---------------------------------------------------------------------------
-- Document moderation and account administration
-- ---------------------------------------------------------------------------
create or replace function public.moderate_document(
  p_document_id uuid, p_decision public.verification_status, p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('moderator');
  v_doc public.offer_documents;
begin
  if not private.can_moderate_document(p_document_id) then
    perform private.fail('OT404', 'Document not found or not under review');
  end if;
  if p_decision not in ('rejected', 'flagged', 'pending') then
    perform private.fail('OT422', 'Moderators can reject, flag or clear a document; only company confirmation verifies it');
  end if;
  if coalesce(char_length(btrim(p_reason)), 0) < 20 then
    perform private.fail('OT422', 'Moderation decisions require a reason of at least 20 characters');
  end if;
  select * into v_doc from public.offer_documents where id = p_document_id for update;
  if v_doc.verification_status = p_decision then
    perform private.fail('OT409', 'The document already has this status');
  end if;

  update public.offer_documents set verification_status = p_decision where id = p_document_id;
  insert into public.verification_evidence (evidence_type, document_id, recorded_by, notes, document_sha256)
  values ('moderator_decision', p_document_id, v_actor, btrim(p_reason),
    (select sha256 from public.document_fingerprints where document_id = p_document_id));

  perform private.notify(v_doc.owner_id, 'document.moderated',
    case p_decision when 'rejected' then 'Your offer document was rejected after review'
                    when 'flagged' then 'Your offer document was flagged for review'
                    else 'A flag on your offer document was cleared' end,
    btrim(p_reason), '/app/offers/' || p_document_id);
  perform private.log_event('document.moderated', 'offer_document', p_document_id,
    jsonb_build_object('from', v_doc.verification_status, 'to', p_decision));
end;
$$;

create or replace function public.set_account_status(
  p_user_id uuid, p_status public.account_status, p_reason text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_role('moderator');
  v_target public.profiles;
begin
  if p_user_id = v_actor then
    perform private.fail('OT409', 'You cannot change your own account status');
  end if;
  select * into v_target from public.profiles where id = p_user_id for update;
  if not found then
    perform private.fail('OT404', 'User not found');
  end if;
  if v_target.role = 'moderator' then
    perform private.fail('OT403', 'Moderator accounts are managed by the platform owner');
  end if;
  if v_target.status = p_status then
    perform private.fail('OT409', 'The account already has this status');
  end if;
  if coalesce(char_length(btrim(p_reason)), 0) < 20 then
    perform private.fail('OT422', 'Account actions require a documented reason of at least 20 characters');
  end if;

  update public.profiles set status = p_status where id = p_user_id;
  perform private.notify(p_user_id, 'account.status_changed',
    case when p_status = 'suspended' then 'Your account has been suspended' else 'Your account has been reinstated' end,
    btrim(p_reason), '/app/settings');
  perform private.log_event('account.status_changed', 'profile', p_user_id,
    jsonb_build_object('status', p_status, 'reason', btrim(p_reason)));
end;
$$;

-- Platform-owner tooling (service role only): the sole path to the moderator role.
create or replace function public.admin_set_user_role(p_user_id uuid, p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set role = p_role where id = p_user_id;
  if not found then
    perform private.fail('OT404', 'User not found');
  end if;
  perform private.log_event('account.role_changed', 'profile', p_user_id, jsonb_build_object('role', p_role), null);
end;
$$;

-- ---------------------------------------------------------------------------
-- Metrics (computed from live data in one round trip)
-- ---------------------------------------------------------------------------
create or replace function public.get_admin_metrics()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('moderator');
  return jsonb_build_object(
    'totalUsers', (select count(*) from public.profiles),
    'usersByRole', (select coalesce(jsonb_object_agg(role, n), '{}'::jsonb)
                    from (select role, count(*) n from public.profiles group by role) s),
    'totalCompanies', (select count(*) from public.companies),
    'verifiedCompanies', (select count(*) from public.companies where verification_status = 'verified'),
    'pendingCompanyReviews', (select count(*) from public.company_verification_requests where status = 'pending'),
    'uploadedOffers', (select count(*) from public.offer_documents),
    'verifiedOffers', (select count(*) from public.offer_documents where verification_status = 'verified'),
    'flaggedOffers', (select count(*) from public.offer_documents where verification_status = 'flagged'),
    'rejectedOffers', (select count(*) from public.offer_documents where verification_status = 'rejected'),
    -- Containment queries are served by the jsonb_path_ops GIN index.
    'duplicateDetections', (
      select count(distinct document_id) from public.verification_results
      where findings @> '[{"category": "duplicate", "severity": "high"}]'
         or findings @> '[{"category": "duplicate", "severity": "medium"}]'
    ),
    'pendingInvestigations', (select count(*) from public.fraud_reports
      where status in ('submitted', 'under_review', 'additional_evidence_required', 'appealed')),
    'substantiatedFindings', (select count(*) from public.fraud_reports where status = 'substantiated'),
    'registryEntries', (select count(*) from public.fraud_registry where status in ('published', 'under_appeal')),
    'pendingAppeals', (select count(*) from public.fraud_appeals where status = 'pending'),
    'uploadsLast14Days', (
      select jsonb_agg(jsonb_build_object('day', s.day::date, 'count', coalesce(u.n, 0)) order by s.day)
      from generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') as s(day)
      left join (
        select date_trunc('day', created_at) as day, count(*) as n
        from public.offer_documents
        where created_at >= date_trunc('day', now()) - interval '13 days'
        group by 1
      ) u on u.day = s.day
    )
  );
end;
$$;

create or replace function public.get_company_metrics(p_company_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('company_admin', 'hr');
  if not private.is_company_member(p_company_id) then
    perform private.fail('OT403', 'You are not a member of this company');
  end if;
  return jsonb_build_object(
    'pendingConfirmations', (select count(*) from public.verification_requests where company_id = p_company_id and status = 'awaiting_company'),
    'confirmed', (select count(*) from public.verification_requests where company_id = p_company_id and status = 'confirmed'),
    'disputed', (select count(*) from public.verification_requests where company_id = p_company_id and status = 'disputed'),
    'issuedReferences', (select count(*) from public.offer_references where company_id = p_company_id),
    'confirmedReferences', (select count(*) from public.offer_references where company_id = p_company_id and status = 'confirmed'),
    'activeMembers', (select count(*) from public.company_members where company_id = p_company_id and status = 'active'),
    'pendingMembers', (select count(*) from public.company_members where company_id = p_company_id and status = 'pending'),
    'openCases', (select count(*) from public.fraud_reports where related_company_id = p_company_id
      and status in ('under_review', 'additional_evidence_required', 'appealed'))
  );
end;
$$;

-- Personal dashboard counters. SECURITY INVOKER: RLS scopes every count to the caller.
create or replace function public.get_my_metrics()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception using errcode = 'OT401', message = 'Authentication required';
  end if;
  return jsonb_build_object(
    'totalOffers', (select count(*) from public.offer_documents where owner_id = v_uid),
    'verifiedOffers', (select count(*) from public.offer_documents where owner_id = v_uid and verification_status = 'verified'),
    'pendingOffers', (select count(*) from public.offer_documents where owner_id = v_uid and verification_status in ('pending', 'processing')),
    'flaggedOffers', (select count(*) from public.offer_documents where owner_id = v_uid and verification_status = 'flagged'),
    'rejectedOffers', (select count(*) from public.offer_documents where owner_id = v_uid and verification_status = 'rejected'),
    'incomingConsentRequests', (select count(*) from public.consent_requests where candidate_id = v_uid and status = 'pending'),
    'outgoingConsentRequests', (select count(*) from public.consent_requests where hr_user_id = v_uid and status = 'pending'),
    'activePermissionsGranted', (select count(*) from public.consent_permissions
      where candidate_id = v_uid and revoked_at is null and expires_at > now()),
    'activePermissionsReceived', (select count(*) from public.consent_permissions
      where hr_user_id = v_uid and revoked_at is null and expires_at > now()),
    'accessEvents30Days', (select count(*) from public.compensation_access_logs
      where candidate_id = v_uid and accessed_at > now() - interval '30 days'),
    'openReferenceChecks', (select count(*) from public.verification_requests
      where requested_by = v_uid and kind = 'reference_check' and status = 'awaiting_company'),
    'completedReferenceChecks', (select count(*) from public.verification_requests
      where requested_by = v_uid and kind = 'reference_check' and status in ('confirmed', 'disputed')),
    'openReports', (select count(*) from public.fraud_reports
      where reporter_id = v_uid and status not in ('closed', 'substantiated', 'unsubstantiated', 'inconclusive')),
    'unreadNotifications', (select count(*) from public.notifications where user_id = v_uid and read_at is null)
  );
end;
$$;

-- Security event recording for sign-in / sign-out performed through Supabase Auth.
create or replace function public.record_auth_event(p_event text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    perform private.fail('OT401', 'Authentication required');
  end if;
  if p_event not in ('auth.signed_in', 'auth.signed_out', 'auth.password_changed') then
    perform private.fail('OT422', 'Unsupported event');
  end if;
  perform private.enforce_rate_limit(v_uid, 'auth.event', 60, 3600);
  perform private.log_event(p_event, 'profile', v_uid);
end;
$$;

-- Rate limiting for operations performed by the trusted backend (uploads).
create or replace function public.consume_rate_limit(
  p_actor uuid, p_action text, p_limit integer, p_window_seconds integer
) returns void
language sql
security definer
set search_path = ''
as $$
  select private.enforce_rate_limit(p_actor, p_action, p_limit, p_window_seconds);
$$;
