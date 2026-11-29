-- Row Level Security and explicit table privileges.
--
-- Supabase grants ALL on public tables to anon/authenticated by default and relies on RLS.
-- OfferTrust additionally revokes everything and re-grants the minimum, so a missing policy
-- can never expose data and clients can only write where a policy and a grant both allow it.
-- All state-changing workflows go through SECURITY DEFINER functions (next migration).

alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.company_verification_requests enable row level security;
alter table public.offer_references enable row level security;
alter table public.offer_documents enable row level security;
alter table public.extracted_offer_details enable row level security;
alter table public.document_fingerprints enable row level security;
alter table public.verification_requests enable row level security;
alter table public.verification_results enable row level security;
alter table public.verification_evidence enable row level security;
alter table public.compensation_records enable row level security;
alter table public.consent_requests enable row level security;
alter table public.consent_permissions enable row level security;
alter table public.compensation_access_logs enable row level security;
alter table public.fraud_reports enable row level security;
alter table public.fraud_evidence enable row level security;
alter table public.fraud_investigations enable row level security;
alter table public.fraud_registry enable row level security;
alter table public.fraud_appeals enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.rate_limits enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- Read access (rows still filtered by the policies below).
grant select on
  public.profiles, public.companies, public.company_members, public.company_verification_requests,
  public.offer_references, public.offer_documents, public.extracted_offer_details,
  public.current_offer_details, public.document_fingerprints, public.verification_requests,
  public.verification_results, public.verification_evidence, public.compensation_records,
  public.consent_requests, public.consent_permissions, public.compensation_access_logs,
  public.fraud_reports, public.fraud_evidence, public.fraud_investigations, public.fraud_registry,
  public.fraud_appeals, public.notifications, public.audit_logs
to authenticated;
grant select on public.fraud_registry to anon;

-- Narrow write access. Role, status and verification columns are never client-writable.
grant update (full_name, headline) on public.profiles to authenticated;
grant update (name, legal_name, website, registration_number, industry, headquarters) on public.companies to authenticated;
grant insert (candidate_id, document_id, label, company_name, job_title, location, currency,
  total_ctc, fixed_compensation, variable_compensation, joining_bonus, annual_bonus)
  on public.compensation_records to authenticated;
grant update (document_id, label, company_name, job_title, location, currency,
  total_ctc, fixed_compensation, variable_compensation, joining_bonus, annual_bonus)
  on public.compensation_records to authenticated;
grant delete on public.compensation_records to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------
-- Users can always read their own profile (including when suspended, so the app can explain
-- the suspension); other profiles are visible only through an established relationship.
create policy "Profiles visible to self and related users" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or private.can_view_profile(id));
create policy "Users update their own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and (select private.current_app_role()) is not null)
  with check (id = (select auth.uid()));

create policy "Active users can browse companies" on public.companies
  for select to authenticated using ((select private.current_app_role()) is not null);
create policy "Company admins update company details" on public.companies
  for update to authenticated
  using (private.is_company_admin(id)) with check (private.is_company_admin(id));

create policy "Members, company admins and moderators read memberships" on public.company_members
  for select to authenticated using (
    (user_id = (select auth.uid()) and (select private.current_app_role()) is not null)
    or private.is_company_member(company_id)
    or (select private.is_moderator())
  );

create policy "Company admins and moderators read verification requests" on public.company_verification_requests
  for select to authenticated using (private.is_company_admin(company_id) or (select private.is_moderator()));

create policy "Company members and moderators read offer references" on public.offer_references
  for select to authenticated using (private.is_company_member(company_id) or (select private.is_moderator()));

-- Written set-based (no per-row function call) so the planner can use indexes and semi-joins;
-- the logic is identical to private.can_moderate_document().
create policy "Owners and reviewing moderators read documents" on public.offer_documents
  for select to authenticated using (
    (owner_id = (select auth.uid()) and (select private.current_app_role()) is not null)
    or (
      (select private.is_moderator())
      and (
        verification_status in ('flagged', 'rejected')
        or exists (select 1 from public.fraud_reports r where r.related_document_id = offer_documents.id)
        or exists (select 1 from public.verification_requests v where v.document_id = offer_documents.id and v.status = 'disputed')
      )
    )
  );

create policy "Document viewers read extraction history" on public.extracted_offer_details
  for select to authenticated using (private.can_view_document(document_id));

create policy "Document viewers read fingerprints" on public.document_fingerprints
  for select to authenticated using (private.can_view_document(document_id));

create policy "Parties read verification requests" on public.verification_requests
  for select to authenticated using (
    (requested_by = (select auth.uid()) and (select private.current_app_role()) is not null)
    or private.is_company_admin(company_id)
    or (select private.is_moderator())
  );

create policy "Document viewers read analysis results" on public.verification_results
  for select to authenticated using (private.can_view_document(document_id));

create policy "Parties read verification evidence" on public.verification_evidence
  for select to authenticated using (
    (document_id is not null and private.can_view_document(document_id))
    or (company_id is not null and private.is_company_admin(company_id))
    or (select private.is_moderator())
    or exists (
      select 1 from public.verification_requests v
      where v.id = verification_request_id and v.requested_by = (select auth.uid())
    )
  );

create policy "Candidates read their compensation" on public.compensation_records
  for select to authenticated using (
    candidate_id = (select auth.uid()) and (select private.current_app_role()) = 'candidate'
  );
create policy "Candidates create their compensation" on public.compensation_records
  for insert to authenticated with check (
    candidate_id = (select auth.uid()) and (select private.current_app_role()) = 'candidate'
    and (document_id is null or private.owns_document(document_id))
  );
create policy "Candidates update their compensation" on public.compensation_records
  for update to authenticated
  using (candidate_id = (select auth.uid()) and (select private.current_app_role()) = 'candidate')
  with check (
    candidate_id = (select auth.uid())
    and (document_id is null or private.owns_document(document_id))
  );
create policy "Candidates delete their compensation" on public.compensation_records
  for delete to authenticated using (
    candidate_id = (select auth.uid()) and (select private.current_app_role()) = 'candidate'
  );

create policy "Participants read consent requests" on public.consent_requests
  for select to authenticated using (
    (candidate_id = (select auth.uid()) or hr_user_id = (select auth.uid()))
    and (select private.current_app_role()) is not null
  );

create policy "Participants read consent permissions" on public.consent_permissions
  for select to authenticated using (
    (candidate_id = (select auth.uid()) or hr_user_id = (select auth.uid()))
    and (select private.current_app_role()) is not null
  );

create policy "Candidates and accessors read access logs" on public.compensation_access_logs
  for select to authenticated using (
    (candidate_id = (select auth.uid()) or accessor_id = (select auth.uid()))
    and (select private.current_app_role()) is not null
  );

create policy "Reporters and moderators read reports" on public.fraud_reports
  for select to authenticated using (
    (reporter_id = (select auth.uid()) and (select private.current_app_role()) is not null)
    or (select private.is_moderator())
  );

create policy "Uploaders and moderators read evidence" on public.fraud_evidence
  for select to authenticated using (
    (uploaded_by = (select auth.uid()) and (select private.current_app_role()) is not null)
    or (select private.is_moderator())
  );

create policy "Moderators and case parties read the investigation timeline" on public.fraud_investigations
  for select to authenticated using (
    (select private.is_moderator()) or (visibility = 'parties' and private.is_case_party(report_id))
  );

create policy "Anyone reads published registry entries" on public.fraud_registry
  for select to anon, authenticated using (status in ('published', 'under_appeal'));
create policy "Moderators read all registry entries" on public.fraud_registry
  for select to authenticated using ((select private.is_moderator()));

create policy "Appellants and moderators read appeals" on public.fraud_appeals
  for select to authenticated using (
    (appellant_id = (select auth.uid()) and (select private.current_app_role()) is not null)
    or (select private.is_moderator())
  );

create policy "Users read their notifications" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Users mark their notifications read" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "Moderators and actors read audit events" on public.audit_logs
  for select to authenticated using (
    (select private.is_moderator())
    or (actor_id = (select auth.uid()) and (select private.current_app_role()) is not null)
  );
-- rate_limits: RLS enabled with no policies; only SECURITY DEFINER functions touch it.
