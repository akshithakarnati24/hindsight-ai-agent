-- CONNECT AI — tenant integrity, hardened provisioning and policy tightening
-- Safe to run more than once. Preserves all existing rows. Does NOT disable RLS and does NOT
-- move users between organizations. Apply AFTER 0001, 0002 and 0003.

-- ─────────────────────────────────────────────────────────────
-- 1. Auth provisioning: profile only from trusted server-side app_metadata
--    - organization_id must name an existing organization (fail closed otherwise)
--    - role is taken from app_metadata.role only when it is a valid role
--      (app_metadata is writable only by the service role / SQL editor, never by users)
--    - raw_user_meta_data is used for display fields only (full_name, department)
-- ─────────────────────────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_org_text text;
  target_org uuid;
  requested_role text;
  safe_role text;
begin
  requested_org_text := nullif(new.raw_app_meta_data ->> 'organization_id', '');

  if requested_org_text is null or new.email is null then
    return new;
  end if;

  select id into target_org
  from public.organizations
  where id::text = requested_org_text
  limit 1;

  if target_org is null then
    return new;
  end if;

  requested_role := nullif(new.raw_app_meta_data ->> 'role', '');
  if requested_role in ('admin', 'investigator', 'viewer') then
    safe_role := requested_role;
  else
    safe_role := 'viewer';
  end if;

  insert into public.profiles (id, organization_id, full_name, email, role, department)
  values (
    new.id,
    target_org,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    new.email,
    safe_role,
    nullif(new.raw_user_meta_data ->> 'department', '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'Creates a profile only when trusted app_metadata.organization_id names an existing organization. Role comes from trusted app_metadata.role (validated) or defaults to viewer. Public sign-ups without server provisioning receive no profile.';

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ─────────────────────────────────────────────────────────────
-- 2. Tenant consistency: child references must stay inside one organization
--    Runs for every write (RLS clients and service role alike).
-- ─────────────────────────────────────────────────────────────
create or replace function public.enforce_tenant_consistency()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent_org uuid;
  incident_org uuid;
  feedback_org uuid;
begin
  -- Organization reassignment is never allowed through the API. (Profiles are excluded here:
  -- the RLS policy already pins organization_id to the caller's organization, and only the
  -- service role / SQL can deliberately move a user to another organization.)
  if tg_op = 'UPDATE'
     and tg_table_name in ('feedback', 'incidents', 'resolutions', 'investigations', 'activity_logs')
     and new.organization_id is distinct from old.organization_id then
    raise exception 'Records cannot be moved to another organization.' using errcode = '42501';
  end if;

  if tg_table_name = 'feedback' then
    if new.product_id is not null then
      select organization_id into parent_org from public.products where id = new.product_id;
      if parent_org is null or parent_org <> new.organization_id then
        raise exception 'Product does not belong to this organization.' using errcode = '42501';
      end if;
    end if;
    if new.created_by is not null then
      select organization_id into parent_org from public.profiles where id = new.created_by;
      if parent_org is null or parent_org <> new.organization_id then
        raise exception 'Creator profile does not belong to this organization.' using errcode = '42501';
      end if;
    end if;

  elsif tg_table_name = 'incidents' then
    if new.product_id is not null then
      select organization_id into parent_org from public.products where id = new.product_id;
      if parent_org is null or parent_org <> new.organization_id then
        raise exception 'Product does not belong to this organization.' using errcode = '42501';
      end if;
    end if;
    if new.assigned_to is not null then
      select organization_id into parent_org from public.profiles where id = new.assigned_to;
      if parent_org is null or parent_org <> new.organization_id then
        raise exception 'Assignee profile does not belong to this organization.' using errcode = '42501';
      end if;
    end if;
    if new.created_by is not null then
      select organization_id into parent_org from public.profiles where id = new.created_by;
      if parent_org is null or parent_org <> new.organization_id then
        raise exception 'Creator profile does not belong to this organization.' using errcode = '42501';
      end if;
    end if;

  elsif tg_table_name = 'resolutions' then
    select organization_id into incident_org from public.incidents where id = new.incident_id;
    if incident_org is null or incident_org <> new.organization_id then
      raise exception 'Incident does not belong to this organization.' using errcode = '42501';
    end if;
    if new.approved_by is not null then
      select organization_id into parent_org from public.profiles where id = new.approved_by;
      if parent_org is null or parent_org <> new.organization_id then
        raise exception 'Approver profile does not belong to this organization.' using errcode = '42501';
      end if;
    end if;

  elsif tg_table_name = 'investigations' then
    select organization_id into incident_org from public.incidents where id = new.incident_id;
    if incident_org is null or incident_org <> new.organization_id then
      raise exception 'Incident does not belong to this organization.' using errcode = '42501';
    end if;
    if new.decided_by is not null then
      select organization_id into parent_org from public.profiles where id = new.decided_by;
      if parent_org is null or parent_org <> new.organization_id then
        raise exception 'Deciding profile does not belong to this organization.' using errcode = '42501';
      end if;
    end if;

  elsif tg_table_name = 'incident_feedback_links' then
    select organization_id into incident_org from public.incidents where id = new.incident_id;
    select organization_id into feedback_org from public.feedback where id = new.feedback_id;
    if incident_org is null or feedback_org is null or incident_org <> feedback_org then
      raise exception 'Incident and feedback must belong to the same organization.' using errcode = '42501';
    end if;

  elsif tg_table_name = 'activity_logs' then
    if new.actor_id is not null then
      select organization_id into parent_org from public.profiles where id = new.actor_id;
      if parent_org is null or parent_org <> new.organization_id then
        raise exception 'Activity actor does not belong to this organization.' using errcode = '42501';
      end if;
    end if;

  elsif tg_table_name = 'profiles' then
    if tg_op = 'INSERT' then
      -- Only administrators or the service role may add profiles to an organization.
      if auth.uid() is not null and not public.is_admin() then
        raise exception 'Only administrators can add profiles.' using errcode = '42501';
      end if;
    end if;
  end if;

  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['feedback', 'incidents', 'resolutions', 'investigations', 'incident_feedback_links', 'activity_logs', 'profiles']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_tenant_consistency', t);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.enforce_tenant_consistency()',
      t || '_tenant_consistency', t
    );
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 3. Tighten the profile update policy: self-service edits stay on the caller's own row
--    and inside the caller's organization. The guard trigger (0001) still blocks
--    role / organization / email changes by non-admins.
-- ─────────────────────────────────────────────────────────────
drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles
  for update to authenticated
  using (organization_id = public.current_org_id() and (id = auth.uid() or public.is_admin()))
  with check (organization_id = public.current_org_id() and (id = auth.uid() or public.is_admin()));

-- ─────────────────────────────────────────────────────────────
-- 4. Read-only helper used by scripts and tests to report provisioning state.
--    Does not modify data. Visible to service role only.
-- ─────────────────────────────────────────────────────────────
create or replace function public.provisioning_audit()
returns table (
  auth_user_id uuid,
  email text,
  has_profile boolean,
  organization_id uuid,
  organization_name text,
  role text
)
language sql
security definer
set search_path = public
as $$
  select u.id, u.email::text, (p.id is not null), p.organization_id, o.name, p.role
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join public.organizations o on o.id = p.organization_id
  order by u.created_at asc
$$;

revoke all on function public.provisioning_audit() from public;
revoke all on function public.provisioning_audit() from anon;
revoke all on function public.provisioning_audit() from authenticated;
grant execute on function public.provisioning_audit() to service_role;
