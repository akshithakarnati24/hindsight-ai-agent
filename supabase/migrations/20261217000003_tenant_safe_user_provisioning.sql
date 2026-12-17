-- CONNECT AI — tenant-safe auth user provisioning.
-- Public/self sign-ups do not receive an organization or profile automatically.
-- Only trusted server-side provisioning may set app_metadata.organization_id.
-- Never trust raw_user_meta_data for organization or role assignment.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_org_text text;
  target_org uuid;
begin
  requested_org_text := nullif(new.raw_app_meta_data ->> 'organization_id', '');

  -- No server-assigned organization: leave the auth user without an app profile.
  -- Edge Functions reject users without a profile, so they cannot access tenant data.
  if requested_org_text is null or new.email is null then
    return new;
  end if;

  -- Compare as text so malformed metadata cannot raise a UUID cast exception.
  select id into target_org
  from public.organizations
  where id::text = requested_org_text
  limit 1;

  -- Invalid or deleted organization: fail closed (no profile).
  if target_org is null then
    return new;
  end if;

  insert into public.profiles (id, organization_id, full_name, email, role, department)
  values (
    new.id,
    target_org,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
    new.email,
    'viewer',
    nullif(new.raw_user_meta_data ->> 'department', '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

comment on function public.handle_new_user() is
  'Creates a viewer profile only when trusted server-side app_metadata contains a valid organization_id. Public sign-ups without server provisioning receive no profile.';
