-- Companies, memberships, company verification and company-issued offer references.

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 160),
  legal_name text check (legal_name is null or char_length(legal_name) <= 200),
  email_domain text not null check (email_domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  website text check (website is null or website ~ '^https://[^\s]+$'),
  registration_number text check (registration_number is null or char_length(registration_number) <= 64),
  industry text check (industry is null or char_length(industry) <= 80),
  headquarters text check (headquarters is null or char_length(headquarters) <= 120),
  verification_status public.company_verification_status not null default 'unverified',
  verified_at timestamptz,
  verified_by uuid references public.profiles (id) on delete set null,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint companies_verified_fields check (
    (verification_status = 'verified') = (verified_at is not null)
  )
);
-- Several unverified claimants may exist for a domain, but only one company can hold it verified.
create unique index companies_verified_domain_key on public.companies (lower(email_domain))
  where verification_status = 'verified';
create index companies_domain_idx on public.companies (lower(email_domain));
create index companies_status_idx on public.companies (verification_status);
create index companies_name_trgm_idx on public.companies using gin (name extensions.gin_trgm_ops);

create trigger companies_touch_updated_at
  before update on public.companies
  for each row execute function private.touch_updated_at();

create table public.company_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  member_role public.membership_role not null,
  status public.membership_status not null default 'pending',
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, user_id)
);
create index company_members_user_idx on public.company_members (user_id, status);
create index company_members_company_idx on public.company_members (company_id, status);

create trigger company_members_touch_updated_at
  before update on public.company_members
  for each row execute function private.touch_updated_at();

create table public.company_verification_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  submitted_by uuid not null references public.profiles (id) on delete restrict,
  statement text not null check (char_length(statement) between 20 and 2000),
  evidence_path text unique,
  evidence_filename text,
  evidence_sha256 char(64) check (evidence_sha256 is null or evidence_sha256 ~ '^[0-9a-f]{64}$'),
  status public.review_status not null default 'pending',
  reviewer_id uuid references public.profiles (id) on delete set null,
  decision_reason text check (decision_reason is null or char_length(decision_reason) <= 2000),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  constraint company_verification_evidence_complete check (
    (evidence_path is null) = (evidence_sha256 is null)
  )
);
create unique index company_verification_one_pending on public.company_verification_requests (company_id)
  where status = 'pending';
create index company_verification_status_idx on public.company_verification_requests (status, created_at);

create table public.offer_references (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  reference_code text not null unique check (reference_code ~ '^[A-Z0-9][A-Z0-9/-]{3,63}$'),
  candidate_name text not null check (char_length(candidate_name) between 2 and 120),
  candidate_email text not null check (candidate_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  job_title text not null check (char_length(job_title) between 2 and 120),
  department text check (department is null or char_length(department) <= 120),
  issue_date date not null,
  annual_ctc numeric(14, 2) check (annual_ctc is null or annual_ctc > 0),
  currency char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  status public.offer_reference_status not null default 'issued',
  issued_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index offer_references_company_idx on public.offer_references (company_id, created_at desc);

create trigger offer_references_touch_updated_at
  before update on public.offer_references
  for each row execute function private.touch_updated_at();
