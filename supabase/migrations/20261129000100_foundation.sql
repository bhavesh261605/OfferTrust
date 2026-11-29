-- OfferTrust foundation: extensions, schemas, enumerations, shared utilities and profiles.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Internal schema. It is NOT exposed through the Data API, so helpers that live here
-- cannot be called directly by clients unless explicitly granted.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('candidate', 'hr', 'company_admin', 'moderator');
create type public.account_status as enum ('active', 'suspended');

create type public.company_verification_status as enum ('unverified', 'pending', 'verified', 'rejected', 'suspended');
create type public.membership_role as enum ('admin', 'hr');
create type public.membership_status as enum ('pending', 'active', 'rejected', 'removed');
create type public.review_status as enum ('pending', 'approved', 'rejected', 'more_info_required');

create type public.processing_status as enum ('queued', 'processing', 'completed', 'failed');
create type public.verification_status as enum ('pending', 'processing', 'verified', 'flagged', 'rejected');
create type public.risk_level as enum ('low', 'medium', 'high');
create type public.extraction_source as enum ('automated', 'user_correction');

create type public.verification_request_kind as enum ('document_confirmation', 'reference_check');
create type public.verification_request_status as enum ('awaiting_company', 'confirmed', 'disputed', 'cancelled');
create type public.evidence_type as enum ('company_confirmation', 'company_dispute', 'moderator_decision');
create type public.offer_reference_status as enum ('issued', 'confirmed', 'revoked');

create type public.compensation_field as enum (
  'total_ctc', 'fixed_compensation', 'variable_compensation', 'joining_bonus', 'annual_bonus',
  'job_title', 'company', 'location', 'verification_status'
);
create type public.consent_request_status as enum ('pending', 'approved', 'rejected', 'cancelled');
create type public.access_outcome as enum (
  'granted', 'denied_not_found', 'denied_not_grantee', 'denied_revoked', 'denied_expired'
);

create type public.fraud_entity_type as enum ('offer_document', 'company', 'recruiter', 'email_domain', 'website');
create type public.fraud_category as enum (
  'fake_offer_letter', 'fake_recruiter', 'company_impersonation', 'manipulated_salary',
  'fraudulent_communication', 'unauthorized_branding', 'suspicious_duplicate'
);
create type public.fraud_case_status as enum (
  'submitted', 'under_review', 'additional_evidence_required', 'substantiated',
  'unsubstantiated', 'inconclusive', 'appealed', 'closed'
);
create type public.investigation_action as enum (
  'submitted', 'assigned', 'status_changed', 'evidence_requested', 'evidence_added', 'note',
  'party_response', 'appeal_submitted', 'appeal_decided', 'registry_published',
  'registry_corrected', 'registry_withdrawn'
);
create type public.event_visibility as enum ('internal', 'parties');
create type public.registry_status as enum ('published', 'under_appeal', 'withdrawn');
create type public.appeal_status as enum ('none', 'pending', 'decision_upheld', 'decision_overturned');

-- ---------------------------------------------------------------------------
-- Shared utilities
-- ---------------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Raises an application error with a stable SQLSTATE that the API layer maps to a
-- user-facing message. Codes: OT401 unauthenticated, OT403 forbidden, OT404 not found,
-- OT409 invalid state / conflict, OT422 validation, OT429 rate limited.
create or replace function private.fail(p_code text, p_message text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = p_code, message = p_message;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null check (char_length(full_name) between 1 and 120),
  role public.app_role not null default 'candidate',
  status public.account_status not null default 'active',
  headline text check (headline is null or char_length(headline) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));
create index profiles_role_idx on public.profiles (role);

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function private.touch_updated_at();
