-- Candidate-owned compensation records and the consent-based sharing model.
-- Compensation is private by default: HR never has a SELECT policy on compensation_records
-- and can only read fields through public.access_shared_compensation().

create table public.compensation_records (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.profiles (id) on delete cascade,
  document_id uuid references public.offer_documents (id) on delete set null,
  label text not null check (char_length(label) between 2 and 120),
  company_name text not null check (char_length(company_name) between 2 and 160),
  job_title text not null check (char_length(job_title) between 2 and 120),
  location text check (location is null or char_length(location) <= 120),
  currency char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  total_ctc numeric(14, 2) check (total_ctc is null or total_ctc >= 0),
  fixed_compensation numeric(14, 2) check (fixed_compensation is null or fixed_compensation >= 0),
  variable_compensation numeric(14, 2) check (variable_compensation is null or variable_compensation >= 0),
  joining_bonus numeric(14, 2) check (joining_bonus is null or joining_bonus >= 0),
  annual_bonus numeric(14, 2) check (annual_bonus is null or annual_bonus >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index compensation_records_candidate_idx on public.compensation_records (candidate_id, created_at desc);

create trigger compensation_records_touch_updated_at
  before update on public.compensation_records
  for each row execute function private.touch_updated_at();

create table public.consent_requests (
  id uuid primary key default gen_random_uuid(),
  hr_user_id uuid not null references public.profiles (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  candidate_id uuid not null references public.profiles (id) on delete cascade,
  requested_fields public.compensation_field[] not null check (cardinality(requested_fields) between 1 and 9),
  purpose text not null check (char_length(purpose) between 10 and 500),
  requested_duration_days smallint not null check (requested_duration_days between 1 and 90),
  status public.consent_request_status not null default 'pending',
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint consent_request_not_self check (hr_user_id <> candidate_id)
);
create unique index consent_requests_one_pending on public.consent_requests (hr_user_id, candidate_id)
  where status = 'pending';
create index consent_requests_candidate_idx on public.consent_requests (candidate_id, status, created_at desc);
create index consent_requests_hr_idx on public.consent_requests (hr_user_id, created_at desc);

create trigger consent_requests_touch_updated_at
  before update on public.consent_requests
  for each row execute function private.touch_updated_at();

create table public.consent_permissions (
  id uuid primary key default gen_random_uuid(),
  consent_request_id uuid not null unique references public.consent_requests (id) on delete cascade,
  candidate_id uuid not null references public.profiles (id) on delete cascade,
  hr_user_id uuid not null references public.profiles (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  compensation_record_id uuid not null references public.compensation_records (id) on delete cascade,
  granted_fields public.compensation_field[] not null check (cardinality(granted_fields) >= 1),
  purpose text not null,
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_reason text check (revoked_reason is null or char_length(revoked_reason) <= 500),
  constraint consent_permission_expiry check (expires_at > granted_at)
);
create index consent_permissions_hr_idx on public.consent_permissions (hr_user_id, expires_at desc);
create index consent_permissions_candidate_idx on public.consent_permissions (candidate_id, granted_at desc);
create index consent_permissions_active_idx on public.consent_permissions (expires_at) where revoked_at is null;

create table public.compensation_access_logs (
  id uuid primary key default gen_random_uuid(),
  permission_id uuid references public.consent_permissions (id) on delete set null,
  accessor_id uuid not null references public.profiles (id) on delete cascade,
  candidate_id uuid references public.profiles (id) on delete cascade,
  compensation_record_id uuid references public.compensation_records (id) on delete set null,
  outcome public.access_outcome not null,
  fields_returned public.compensation_field[] not null default '{}',
  accessed_at timestamptz not null default now()
);
create index compensation_access_candidate_idx on public.compensation_access_logs (candidate_id, accessed_at desc);
create index compensation_access_accessor_idx on public.compensation_access_logs (accessor_id, accessed_at desc);
create index compensation_access_permission_idx on public.compensation_access_logs (permission_id);
