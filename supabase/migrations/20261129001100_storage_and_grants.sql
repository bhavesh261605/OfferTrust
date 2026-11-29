-- Private storage buckets, storage access policies and function privileges.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('offer-documents', 'offer-documents', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg']),
  ('fraud-evidence', 'fraud-evidence', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg']),
  ('company-documents', 'company-documents', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Reads are authorised against the owning database record. Writes have no client policy at
-- all: only the trusted backend (service role) uploads, after validating and hashing files.
create or replace function private.can_read_storage_object(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.current_app_role() is not null and case p_bucket
    when 'offer-documents' then exists (
      select 1 from public.offer_documents d
      where d.storage_path = p_name and private.can_view_document(d.id))
    when 'fraud-evidence' then exists (
      select 1 from public.fraud_evidence e
      where e.storage_path = p_name and (e.uploaded_by = auth.uid() or private.is_moderator()))
    when 'company-documents' then exists (
      select 1 from public.company_verification_requests r
      where r.evidence_path = p_name and (private.is_company_admin(r.company_id) or private.is_moderator()))
    else false
  end;
$$;

create policy "OfferTrust private objects are readable by authorised users"
  on storage.objects for select to authenticated
  using (
    bucket_id in ('offer-documents', 'fraud-evidence', 'company-documents')
    and private.can_read_storage_object(bucket_id, name)
  );

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.current_app_role(),
  private.is_moderator(),
  private.is_company_admin(uuid),
  private.is_company_member(uuid),
  private.owns_document(uuid),
  private.can_moderate_document(uuid),
  private.can_view_document(uuid),
  private.can_view_profile(uuid),
  private.is_case_party(uuid),
  private.can_read_storage_object(text, text)
to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Callable by signed-in users (each function authorises the caller itself).
grant execute on function
  public.correct_extracted_details(uuid, jsonb),
  public.request_document_verification(uuid, uuid, text, boolean),
  public.cancel_verification_request(uuid),
  public.create_reference_check(uuid, text, text, text, text, text),
  public.get_verification_claims(uuid),
  public.respond_to_verification_request(uuid, text, text[], text),
  public.register_company(text, text, text, text, text, text, text),
  public.review_company_verification(uuid, public.review_status, text),
  public.request_company_membership(uuid),
  public.decide_company_membership(uuid, boolean),
  public.remove_company_member(uuid),
  public.issue_offer_reference(uuid, text, text, text, date, text, numeric, text),
  public.revoke_offer_reference(uuid),
  public.create_consent_request(uuid, text, public.compensation_field[], text, integer),
  public.cancel_consent_request(uuid),
  public.respond_to_consent_request(uuid, boolean, public.compensation_field[], integer, uuid),
  public.revoke_consent_permission(uuid, text),
  public.access_shared_compensation(uuid),
  public.submit_fraud_report(public.fraud_entity_type, text, public.fraud_category, text, text, uuid, uuid),
  public.get_company_cases(uuid),
  public.respond_to_fraud_case(uuid, text),
  public.assign_fraud_case(uuid, uuid),
  public.transition_fraud_case(uuid, public.fraud_case_status, text),
  public.add_case_note(uuid, text, public.event_visibility),
  public.publish_registry_entry(uuid, text, text, uuid[]),
  public.correct_registry_entry(uuid, text, text, text),
  public.withdraw_registry_entry(uuid, text),
  public.submit_fraud_appeal(uuid, text),
  public.decide_fraud_appeal(uuid, boolean, text, public.fraud_case_status),
  public.moderate_document(uuid, public.verification_status, text),
  public.set_account_status(uuid, public.account_status, text),
  public.get_admin_metrics(),
  public.get_company_metrics(uuid),
  public.get_my_metrics(),
  public.record_auth_event(text)
to authenticated;

-- Public confirmation lookup (no personal data returned).
grant execute on function public.lookup_confirmation(text) to anon, authenticated;

-- Trusted backend only.
grant execute on function
  public.register_offer_document(uuid, uuid, text, text, text, integer, text),
  public.start_document_processing(uuid),
  public.record_document_extraction(uuid, text, numeric, jsonb, text, integer[], text[], jsonb),
  public.get_document_matches(uuid),
  public.get_analysis_context(uuid),
  public.record_document_analysis(uuid, text, smallint, public.risk_level, smallint, jsonb, uuid),
  public.fail_document_processing(uuid, text),
  public.submit_company_verification(uuid, uuid, text, text, text, text),
  public.register_fraud_evidence(uuid, uuid, uuid, text, text, text, integer, text, text),
  public.admin_set_user_role(uuid, public.app_role),
  public.consume_rate_limit(uuid, text, integer, integer)
to service_role;
