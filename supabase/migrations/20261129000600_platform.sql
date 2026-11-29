-- Notifications, append-only audit log, rate limiting and the private helper functions used
-- by RLS policies and workflow functions.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (char_length(kind) <= 60),
  title text not null check (char_length(title) <= 160),
  body text check (body is null or char_length(body) <= 1000),
  link text check (link is null or link ~ '^/[^/]'),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_role text,
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  resource_type text not null check (char_length(resource_type) <= 60),
  resource_id uuid,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);
create index audit_logs_resource_idx on public.audit_logs (resource_type, resource_id);
create index audit_logs_action_idx on public.audit_logs (action, created_at desc);

-- The audit trail is append-only for every role, including the service role.
create or replace function private.prevent_audit_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.fail('OT403', 'Audit records are immutable');
  return null;
end;
$$;

create trigger audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function private.prevent_audit_mutation();
create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  for each statement execute function private.prevent_audit_mutation();

create table public.rate_limits (
  bucket_key text not null,
  window_start timestamptz not null,
  hits integer not null default 1,
  primary key (bucket_key, window_start)
);

-- ---------------------------------------------------------------------------
-- Identity and authorization helpers (SECURITY DEFINER so policies can consult
-- other tables without recursive RLS evaluation).
-- ---------------------------------------------------------------------------

-- Role of the calling user, or NULL when unauthenticated or suspended.
create or replace function private.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p
  where p.id = auth.uid() and p.status = 'active';
$$;

create or replace function private.role_of(p_user uuid)
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = p_user and p.status = 'active';
$$;

create or replace function private.is_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_app_role() = 'moderator', false);
$$;

create or replace function private.is_company_admin(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.current_app_role() is not null and exists (
    select 1 from public.company_members m
    where m.company_id = p_company and m.user_id = auth.uid()
      and m.member_role = 'admin' and m.status = 'active'
  );
$$;

create or replace function private.is_company_member(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.current_app_role() is not null and exists (
    select 1 from public.company_members m
    where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'active'
  );
$$;

create or replace function private.owns_document(p_document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.current_app_role() is not null and exists (
    select 1 from public.offer_documents d where d.id = p_document and d.owner_id = auth.uid()
  );
$$;

-- Moderators may inspect a document only when it is part of a review: flagged, rejected,
-- disputed by a company, or attached to a fraud report.
create or replace function private.can_moderate_document(p_document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_moderator() and exists (
    select 1 from public.offer_documents d
    where d.id = p_document and (
      d.verification_status in ('flagged', 'rejected')
      or exists (select 1 from public.fraud_reports r where r.related_document_id = d.id)
      or exists (
        select 1 from public.verification_requests v
        where v.document_id = d.id and v.status = 'disputed'
      )
    )
  );
$$;

create or replace function private.can_view_document(p_document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.owns_document(p_document) or private.can_moderate_document(p_document);
$$;

-- A profile is visible to its owner, moderators, colleagues/admins of the same company,
-- and the counterparty of a consent or verification relationship.
create or replace function private.can_view_profile(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.current_app_role() is not null and (
    p_target = auth.uid()
    or private.is_moderator()
    or exists (
      select 1 from public.company_members target_m
      join public.company_members viewer_m on viewer_m.company_id = target_m.company_id
      where target_m.user_id = p_target and viewer_m.user_id = auth.uid()
        and viewer_m.status = 'active'
        and (viewer_m.member_role = 'admin' or target_m.status = 'active')
    )
    or exists (
      select 1 from public.consent_requests c
      where (c.hr_user_id = auth.uid() and c.candidate_id = p_target)
         or (c.candidate_id = auth.uid() and c.hr_user_id = p_target)
    )
    or exists (
      select 1 from public.verification_requests v
      where v.requested_by = p_target and private.is_company_admin(v.company_id)
    )
  );
$$;

-- Parties to a case: the reporter and administrators of the reported company.
create or replace function private.is_case_party(p_report uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.current_app_role() is not null and exists (
    select 1 from public.fraud_reports r
    where r.id = p_report and (
      r.reporter_id = auth.uid()
      or (r.related_company_id is not null and private.is_company_admin(r.related_company_id))
    )
  );
$$;

-- ---------------------------------------------------------------------------
-- Internal side-effect helpers (not executable by API roles).
-- ---------------------------------------------------------------------------
create or replace function private.log_event(
  p_action text,
  p_resource_type text,
  p_resource_id uuid,
  p_metadata jsonb default '{}'::jsonb,
  p_actor uuid default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := coalesce(p_actor, auth.uid());
begin
  insert into public.audit_logs (actor_id, actor_role, action, resource_type, resource_id, metadata)
  values (
    v_actor,
    coalesce((select p.role::text from public.profiles p where p.id = v_actor), 'system'),
    p_action, p_resource_type, p_resource_id, coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

create or replace function private.notify(
  p_user uuid, p_kind text, p_title text, p_body text, p_link text
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, title, body, link)
  values (p_user, p_kind, p_title, p_body, p_link);
$$;

create or replace function private.notify_company_admins(
  p_company uuid, p_kind text, p_title text, p_body text, p_link text
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, title, body, link)
  select m.user_id, p_kind, p_title, p_body, p_link
  from public.company_members m
  where m.company_id = p_company and m.member_role = 'admin' and m.status = 'active';
$$;

create or replace function private.notify_moderators(
  p_kind text, p_title text, p_body text, p_link text
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, title, body, link)
  select p.id, p_kind, p_title, p_body, p_link
  from public.profiles p
  where p.role = 'moderator' and p.status = 'active';
$$;

-- Fixed-window rate limiting shared by all application instances.
create or replace function private.enforce_rate_limit(
  p_actor uuid, p_action text, p_limit integer, p_window_seconds integer
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds
  );
  v_hits integer;
begin
  insert into public.rate_limits as r (bucket_key, window_start, hits)
  values (p_action || ':' || coalesce(p_actor::text, 'anonymous'), v_window, 1)
  on conflict (bucket_key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;

  if v_hits > p_limit then
    perform private.fail('OT429', 'Too many requests. Please wait before trying again.');
  end if;
end;
$$;

-- Guard used at the top of workflow functions.
create or replace function private.require_role(variadic p_roles public.app_role[])
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.app_role := private.current_app_role();
begin
  if auth.uid() is null then
    perform private.fail('OT401', 'Authentication required');
  end if;
  if v_role is null then
    perform private.fail('OT403', 'Your account is not active');
  end if;
  if not (v_role = any (p_roles)) then
    perform private.fail('OT403', 'You do not have permission to perform this action');
  end if;
  return auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- Profile provisioning. Self-service sign-up may request candidate, hr or company_admin.
-- The moderator role can never be self-assigned; it is granted through
-- public.admin_set_user_role(), which only the service role can execute.
-- ---------------------------------------------------------------------------
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_requested text := new.raw_user_meta_data ->> 'requested_role';
  v_role public.app_role := case
    when v_requested in ('candidate', 'hr', 'company_admin') then v_requested::public.app_role
    else 'candidate'
  end;
  v_name text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '');
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, left(coalesce(v_name, split_part(new.email, '@', 1)), 120), v_role);

  perform private.log_event('account.created', 'profile', new.id,
    jsonb_build_object('role', v_role), new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();
