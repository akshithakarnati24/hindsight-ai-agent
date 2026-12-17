-- CONNECT AI — production schema (Supabase PostgreSQL)
-- Run this migration in the Supabase SQL editor, or with `npx supabase db push`.
-- Preview mode uses SQLite with the same table and column names (not this file).

create extension if not exists pgcrypto;

-- ─────────────────────────────────────────────────────────────
-- Helper functions (SECURITY DEFINER avoids recursive RLS reads)
-- ─────────────────────────────────────────────────────────────
create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select organization_id from public.profiles where id = auth.uid()
$$;

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() = 'admin', false)
$$;

create or replace function public.is_writer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_user_role() in ('admin', 'investigator'), false)
$$;

grant execute on function public.current_org_id() to authenticated;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_writer() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Tables
-- ─────────────────────────────────────────────────────────────
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  full_name text not null,
  email text not null,
  role text not null default 'viewer' check (role in ('admin', 'investigator', 'viewer')),
  department text,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  model_name text not null,
  sku text,
  hardware_revision text,
  current_os_version text,
  created_at timestamptz not null default now(),
  unique (organization_id, sku)
);

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  customer_ref text not null,
  category text not null,
  severity text not null check (severity in ('critical', 'high', 'medium', 'low')),
  os_version text,
  description text not null,
  status text not null default 'new' check (status in ('new', 'under_review', 'linked', 'resolved', 'closed')),
  is_demo boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.incidents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  incident_code text not null,
  title text not null,
  product_id uuid references public.products(id) on delete set null,
  category text not null,
  severity text not null check (severity in ('critical', 'high', 'medium', 'low')),
  status text not null default 'open' check (status in ('open', 'investigating', 'pending_approval', 'resolved', 'closed')),
  os_version text,
  description text not null,
  assigned_to uuid references public.profiles(id) on delete set null,
  suspected_root_cause text,
  verified_root_cause text,
  is_demo boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (organization_id, incident_code)
);

create table if not exists public.incident_feedback_links (
  incident_id uuid not null references public.incidents(id) on delete cascade,
  feedback_id uuid not null references public.feedback(id) on delete cascade,
  primary key (incident_id, feedback_id)
);

create table if not exists public.resolutions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  incident_id uuid not null references public.incidents(id) on delete cascade,
  title text not null,
  root_cause_summary text not null,
  corrective_action text not null,
  preventive_action text not null,
  effectiveness_status text not null default 'unverified' check (effectiveness_status in ('unverified', 'verified', 'deprecated')),
  reuse_count integer not null default 0 check (reuse_count >= 0),
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.investigations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  incident_id uuid not null references public.incidents(id) on delete cascade,
  ai_summary text,
  hypotheses_json jsonb,
  recalled_memory_ids jsonb,
  recalled_memories_json jsonb,
  recommended_actions_json jsonb,
  suggested_steps_json jsonb,
  root_causes_json jsonb,
  evidence_trace_json jsonb,
  uncertainty_notes text,
  confidence_explanation text,
  hindsight_mode text not null default 'hindsight_recall' check (hindsight_mode in ('hindsight_recall', 'degraded_no_memory')),
  decision text not null default 'pending' check (decision in ('pending', 'approved', 'modified', 'rejected')),
  investigator_notes text,
  decided_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.memory_references (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  entity_type text not null check (entity_type in ('feedback', 'incident', 'resolution')),
  entity_id uuid not null,
  hindsight_bank_id text not null,
  sync_status text not null default 'pending' check (sync_status in ('pending', 'synced', 'failed')),
  last_synced_at timestamptz,
  error_message text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  unique (organization_id, entity_type, entity_id)
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text,
  entity_id uuid,
  details_json jsonb,
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- Indexes
-- ─────────────────────────────────────────────────────────────
create index if not exists idx_profiles_org on public.profiles(organization_id);
create index if not exists idx_products_org on public.products(organization_id);
create index if not exists idx_feedback_org on public.feedback(organization_id);
create index if not exists idx_feedback_product on public.feedback(product_id);
create index if not exists idx_feedback_created on public.feedback(created_at desc);
create index if not exists idx_incidents_org on public.incidents(organization_id);
create index if not exists idx_incidents_product on public.incidents(product_id);
create index if not exists idx_incidents_status on public.incidents(status);
create index if not exists idx_incidents_created on public.incidents(created_at desc);
create index if not exists idx_links_feedback on public.incident_feedback_links(feedback_id);
create index if not exists idx_resolutions_org on public.resolutions(organization_id);
create index if not exists idx_resolutions_incident on public.resolutions(incident_id);
create index if not exists idx_investigations_org on public.investigations(organization_id);
create index if not exists idx_investigations_incident on public.investigations(incident_id);
create index if not exists idx_investigations_created on public.investigations(created_at desc);
create index if not exists idx_memory_refs_org on public.memory_references(organization_id);
create index if not exists idx_memory_refs_status on public.memory_references(sync_status);
create index if not exists idx_memory_refs_entity on public.memory_references(entity_type, entity_id);
create index if not exists idx_activity_org on public.activity_logs(organization_id);
create index if not exists idx_activity_created on public.activity_logs(created_at desc);

-- ─────────────────────────────────────────────────────────────
-- Triggers
-- ─────────────────────────────────────────────────────────────

-- Non-admins may edit their own name/department, but never their role or organization.
create or replace function public.prevent_profile_privilege_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role
       or new.organization_id is distinct from old.organization_id
       or new.email is distinct from old.email then
      raise exception 'Only administrators can change role, organization or email.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard
before update on public.profiles
for each row execute function public.prevent_profile_privilege_escalation();

-- New auth users get a viewer profile in the default organization.
-- Role is NEVER read from user metadata (prevents self-escalation at signup).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  default_org uuid;
begin
  select id into default_org from public.organizations order by created_at asc limit 1;
  if default_org is null then
    return new;
  end if;
  insert into public.profiles (id, organization_id, full_name, email, role, department)
  values (
    new.id,
    default_org,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    new.email,
    'viewer',
    nullif(new.raw_user_meta_data ->> 'department', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();
