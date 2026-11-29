-- Offer documents, extraction history, fingerprints, verification requests, automated
-- analysis results and authoritative verification evidence.

create table public.offer_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  storage_path text not null unique,
  original_filename text not null check (char_length(original_filename) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  processing_status public.processing_status not null default 'queued',
  processing_error text check (processing_error is null or char_length(processing_error) <= 500),
  verification_status public.verification_status not null default 'pending',
  risk_level public.risk_level,
  risk_score smallint check (risk_score is null or risk_score between 0 and 100),
  company_id uuid references public.companies (id) on delete set null,
  duplicate_of uuid references public.offer_documents (id) on delete set null,
  document_metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(document_metadata) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index offer_documents_owner_idx on public.offer_documents (owner_id, created_at desc);
create index offer_documents_status_idx on public.offer_documents (verification_status, created_at desc);
create index offer_documents_created_idx on public.offer_documents (created_at desc);
create index offer_documents_company_idx on public.offer_documents (company_id);
create index offer_documents_duplicate_idx on public.offer_documents (duplicate_of) where duplicate_of is not null;

create trigger offer_documents_touch_updated_at
  before update on public.offer_documents
  for each row execute function private.touch_updated_at();

-- Verification state machine, enforced in the database for every writer (including the
-- service role). The TypeScript mirror lives in src/lib/domain/verification-state.ts and a
-- database test asserts both agree.
create or replace function private.verification_transition_allowed(
  p_from public.verification_status,
  p_to public.verification_status
) returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_from = p_to or (p_from, p_to) in (
    ('pending'::public.verification_status, 'processing'::public.verification_status),
    ('pending', 'verified'), ('pending', 'flagged'), ('pending', 'rejected'),
    ('processing', 'pending'), ('processing', 'flagged'), ('processing', 'verified'), ('processing', 'rejected'),
    ('flagged', 'processing'), ('flagged', 'pending'), ('flagged', 'verified'), ('flagged', 'rejected'),
    ('verified', 'rejected')
  );
$$;

create or replace function private.enforce_verification_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.verification_transition_allowed(old.verification_status, new.verification_status) then
    perform private.fail('OT409', format('Verification status cannot change from %s to %s',
      old.verification_status, new.verification_status));
  end if;
  return new;
end;
$$;

create trigger offer_documents_verification_transition
  before update of verification_status on public.offer_documents
  for each row execute function private.enforce_verification_transition();

-- Versioned extraction: version 1 is the automated extraction, every correction adds a new
-- version so the full correction history is preserved. Extracted data is never treated as
-- proof of authenticity; verified facts live in verification_evidence.
create table public.extracted_offer_details (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.offer_documents (id) on delete cascade,
  version smallint not null check (version >= 1),
  source public.extraction_source not null,
  provider text not null check (char_length(provider) <= 40),
  confidence numeric(5, 2) check (confidence is null or confidence between 0 and 100),
  candidate_name text check (candidate_name is null or char_length(candidate_name) <= 120),
  company_name text check (company_name is null or char_length(company_name) <= 160),
  job_title text check (job_title is null or char_length(job_title) <= 120),
  department text check (department is null or char_length(department) <= 120),
  currency char(3) check (currency is null or currency ~ '^[A-Z]{3}$'),
  annual_ctc numeric(14, 2) check (annual_ctc is null or annual_ctc >= 0),
  fixed_compensation numeric(14, 2) check (fixed_compensation is null or fixed_compensation >= 0),
  variable_compensation numeric(14, 2) check (variable_compensation is null or variable_compensation >= 0),
  bonus numeric(14, 2) check (bonus is null or bonus >= 0),
  joining_date date,
  issue_date date,
  signatory text check (signatory is null or char_length(signatory) <= 160),
  offer_reference text check (offer_reference is null or char_length(offer_reference) <= 64),
  issuer_email text check (issuer_email is null or char_length(issuer_email) <= 254),
  issuer_domain text check (issuer_domain is null or char_length(issuer_domain) <= 253),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (document_id, version),
  constraint extraction_correction_has_author check (source = 'automated' or created_by is not null)
);
create index extracted_offer_reference_idx on public.extracted_offer_details (upper(offer_reference))
  where offer_reference is not null;

-- Current extraction per document (latest version).
create view public.current_offer_details
with (security_invoker = true) as
select distinct on (document_id) *
from public.extracted_offer_details
order by document_id, version desc;

-- Fingerprints. sha256 identifies identical bytes; text_sha256 identifies identical
-- normalised text; minhash + lsh_bands support privacy-preserving similarity search
-- without storing document text.
create table public.document_fingerprints (
  document_id uuid primary key references public.offer_documents (id) on delete cascade,
  algorithm text not null default 'SHA-256' check (algorithm = 'SHA-256'),
  sha256 char(64) not null check (sha256 ~ '^[0-9a-f]{64}$'),
  text_sha256 char(64) check (text_sha256 is null or text_sha256 ~ '^[0-9a-f]{64}$'),
  minhash integer[] check (minhash is null or cardinality(minhash) = 64),
  lsh_bands text[] check (lsh_bands is null or cardinality(lsh_bands) = 16),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index document_fingerprints_sha256_idx on public.document_fingerprints (sha256);
create index document_fingerprints_text_idx on public.document_fingerprints (text_sha256) where text_sha256 is not null;
create index document_fingerprints_bands_idx on public.document_fingerprints using gin (lsh_bands);

create trigger document_fingerprints_touch_updated_at
  before update on public.document_fingerprints
  for each row execute function private.touch_updated_at();

create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  kind public.verification_request_kind not null,
  document_id uuid references public.offer_documents (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  offer_reference text check (offer_reference is null or char_length(offer_reference) <= 64),
  candidate_name text check (candidate_name is null or char_length(candidate_name) <= 120),
  candidate_email text check (candidate_email is null or candidate_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  job_title text check (job_title is null or char_length(job_title) <= 120),
  share_compensation boolean not null default false,
  message text check (message is null or char_length(message) <= 1000),
  status public.verification_request_status not null default 'awaiting_company',
  responded_by uuid references public.profiles (id) on delete set null,
  responded_at timestamptz,
  response_notes text check (response_notes is null or char_length(response_notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint verification_request_shape check (
    (kind = 'document_confirmation' and document_id is not null)
    or (kind = 'reference_check' and document_id is null and offer_reference is not null and candidate_email is not null)
  )
);
create unique index verification_requests_one_open_per_document on public.verification_requests (document_id)
  where status = 'awaiting_company' and kind = 'document_confirmation';
create index verification_requests_company_idx on public.verification_requests (company_id, status, created_at desc);
create index verification_requests_requester_idx on public.verification_requests (requested_by, created_at desc);
create index verification_requests_document_idx on public.verification_requests (document_id);

create trigger verification_requests_touch_updated_at
  before update on public.verification_requests
  for each row execute function private.touch_updated_at();

-- Automated analysis runs (risk indicators, never proof of fraud).
create table public.verification_results (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.offer_documents (id) on delete cascade,
  engine_version text not null,
  extraction_version smallint,
  risk_level public.risk_level not null,
  risk_score smallint not null check (risk_score between 0 and 100),
  findings jsonb not null default '[]'::jsonb check (jsonb_typeof(findings) = 'array'),
  created_at timestamptz not null default now()
);
create index verification_results_document_idx on public.verification_results (document_id, created_at desc);
create index verification_results_findings_idx on public.verification_results using gin (findings jsonb_path_ops);

-- Authoritative evidence: company confirmations/disputes and moderator decisions.
create table public.verification_evidence (
  id uuid primary key default gen_random_uuid(),
  evidence_type public.evidence_type not null,
  document_id uuid references public.offer_documents (id) on delete cascade,
  verification_request_id uuid references public.verification_requests (id) on delete cascade,
  company_id uuid references public.companies (id) on delete set null,
  recorded_by uuid not null references public.profiles (id) on delete restrict,
  confirmed_fields text[] not null default '{}' check (
    confirmed_fields <@ array['candidate_identity', 'offer_reference', 'position', 'issue_date', 'compensation']
  ),
  document_sha256 char(64) check (document_sha256 is null or document_sha256 ~ '^[0-9a-f]{64}$'),
  notes text check (notes is null or char_length(notes) <= 2000),
  confirmation_code text unique check (confirmation_code is null or confirmation_code ~ '^OTC-[A-Z0-9]{16}$'),
  created_at timestamptz not null default now(),
  constraint evidence_subject check (document_id is not null or verification_request_id is not null),
  constraint confirmation_code_only_for_confirmations check (
    confirmation_code is null or evidence_type = 'company_confirmation'
  )
);
create index verification_evidence_document_idx on public.verification_evidence (document_id, created_at desc);
create index verification_evidence_request_idx on public.verification_evidence (verification_request_id);
create index verification_evidence_company_idx on public.verification_evidence (company_id, created_at desc);
