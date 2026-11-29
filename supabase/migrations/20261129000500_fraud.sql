-- Fraud reporting, evidence, investigation timeline, the controlled registry and appeals.

create sequence private.fraud_case_seq;

create or replace function private.next_case_number()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'OT-' || to_char(now() at time zone 'utc', 'YYYY') || '-'
    || lpad(nextval('private.fraud_case_seq')::text, 6, '0');
$$;

create table public.fraud_reports (
  id uuid primary key default gen_random_uuid(),
  case_number text not null unique default private.next_case_number(),
  reporter_id uuid not null references public.profiles (id) on delete restrict,
  entity_type public.fraud_entity_type not null,
  entity_reference text not null check (char_length(entity_reference) between 2 and 300),
  related_document_id uuid references public.offer_documents (id) on delete set null,
  related_company_id uuid references public.companies (id) on delete set null,
  category public.fraud_category not null,
  title text not null check (char_length(title) between 5 and 160),
  description text not null check (char_length(description) between 20 and 5000),
  status public.fraud_case_status not null default 'submitted',
  assigned_moderator_id uuid references public.profiles (id) on delete set null,
  decision_summary text check (decision_summary is null or char_length(decision_summary) <= 2000),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index fraud_reports_reporter_idx on public.fraud_reports (reporter_id, created_at desc);
create index fraud_reports_status_idx on public.fraud_reports (status, created_at desc);
create index fraud_reports_assignee_idx on public.fraud_reports (assigned_moderator_id) where assigned_moderator_id is not null;
create index fraud_reports_company_idx on public.fraud_reports (related_company_id) where related_company_id is not null;
create index fraud_reports_document_idx on public.fraud_reports (related_document_id) where related_document_id is not null;

create trigger fraud_reports_touch_updated_at
  before update on public.fraud_reports
  for each row execute function private.touch_updated_at();

-- Investigation state machine (mirrored in src/lib/domain/fraud-workflow.ts).
create or replace function private.fraud_transition_allowed(
  p_from public.fraud_case_status,
  p_to public.fraud_case_status
) returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_from = p_to or (p_from, p_to) in (
    ('submitted'::public.fraud_case_status, 'under_review'::public.fraud_case_status),
    ('submitted', 'closed'),
    ('under_review', 'additional_evidence_required'), ('under_review', 'substantiated'),
    ('under_review', 'unsubstantiated'), ('under_review', 'inconclusive'),
    ('additional_evidence_required', 'under_review'), ('additional_evidence_required', 'inconclusive'),
    ('additional_evidence_required', 'closed'),
    ('substantiated', 'appealed'), ('substantiated', 'closed'),
    ('unsubstantiated', 'appealed'), ('unsubstantiated', 'closed'),
    ('inconclusive', 'under_review'), ('inconclusive', 'appealed'), ('inconclusive', 'closed'),
    ('appealed', 'substantiated'), ('appealed', 'unsubstantiated'), ('appealed', 'inconclusive')
  );
$$;

create or replace function private.enforce_fraud_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.fraud_transition_allowed(old.status, new.status) then
    perform private.fail('OT409', format('Case status cannot change from %s to %s', old.status, new.status));
  end if;
  return new;
end;
$$;

create trigger fraud_reports_status_transition
  before update of status on public.fraud_reports
  for each row execute function private.enforce_fraud_transition();

create table public.fraud_evidence (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.fraud_reports (id) on delete cascade,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  storage_path text not null unique,
  original_filename text not null check (char_length(original_filename) between 1 and 255),
  mime_type text not null check (mime_type in ('application/pdf', 'image/png', 'image/jpeg')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  sha256 char(64) not null check (sha256 ~ '^[0-9a-f]{64}$'),
  description text check (description is null or char_length(description) <= 500),
  created_at timestamptz not null default now()
);
create index fraud_evidence_report_idx on public.fraud_evidence (report_id, created_at);

create table public.fraud_investigations (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.fraud_reports (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  actor_role public.app_role,
  action public.investigation_action not null,
  visibility public.event_visibility not null default 'parties',
  from_status public.fraud_case_status,
  to_status public.fraud_case_status,
  notes text check (notes is null or char_length(notes) <= 3000),
  created_at timestamptz not null default now()
);
create index fraud_investigations_report_idx on public.fraud_investigations (report_id, created_at);

create table public.fraud_registry (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.fraud_reports (id) on delete restrict,
  case_number text not null unique,
  entity_type public.fraud_entity_type not null,
  public_entity_reference text not null check (char_length(public_entity_reference) between 2 and 200),
  category public.fraud_category not null,
  finding_summary text not null check (char_length(finding_summary) between 20 and 2000),
  evidence_references text[] not null check (cardinality(evidence_references) >= 1),
  decision text not null default 'substantiated' check (decision = 'substantiated'),
  investigated_at timestamptz not null,
  reviewer_id uuid not null references public.profiles (id) on delete restrict,
  status public.registry_status not null default 'published',
  appeal_status public.appeal_status not null default 'none',
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index fraud_registry_public_idx on public.fraud_registry (status, published_at desc);
create index fraud_registry_reference_trgm_idx on public.fraud_registry
  using gin (public_entity_reference extensions.gin_trgm_ops);

create trigger fraud_registry_touch_updated_at
  before update on public.fraud_registry
  for each row execute function private.touch_updated_at();

-- Only substantiated findings may ever enter the registry, regardless of the caller.
create or replace function private.enforce_registry_substantiated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.fraud_case_status;
begin
  select status into v_status from public.fraud_reports where id = new.report_id;
  if v_status is distinct from 'substantiated' then
    perform private.fail('OT409', 'Only substantiated findings can be published to the registry');
  end if;
  return new;
end;
$$;

create trigger fraud_registry_requires_substantiated
  before insert on public.fraud_registry
  for each row execute function private.enforce_registry_substantiated();

create table public.fraud_appeals (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.fraud_reports (id) on delete cascade,
  registry_id uuid references public.fraud_registry (id) on delete set null,
  appellant_id uuid not null references public.profiles (id) on delete restrict,
  original_status public.fraud_case_status not null
    check (original_status in ('substantiated', 'unsubstantiated', 'inconclusive')),
  grounds text not null check (char_length(grounds) between 20 and 3000),
  status public.appeal_status not null default 'pending' check (status <> 'none'),
  decision_reason text check (decision_reason is null or char_length(decision_reason) <= 2000),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index fraud_appeals_one_pending on public.fraud_appeals (report_id) where status = 'pending';
create index fraud_appeals_status_idx on public.fraud_appeals (status, created_at);
create index fraud_appeals_appellant_idx on public.fraud_appeals (appellant_id, created_at desc);
