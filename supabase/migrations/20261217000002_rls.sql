-- CONNECT AI — Row Level Security (Supabase PostgreSQL)
-- Every organization-owned table is restricted to the caller's organization.
-- Viewer: read only. Investigator: create/edit operational records. Admin: manage settings and users.
-- Edge Functions use the service role only after verifying the caller's JWT and profile role.

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.feedback enable row level security;
alter table public.incidents enable row level security;
alter table public.incident_feedback_links enable row level security;
alter table public.resolutions enable row level security;
alter table public.investigations enable row level security;
alter table public.memory_references enable row level security;
alter table public.activity_logs enable row level security;

-- organizations
drop policy if exists "organizations_select_own" on public.organizations;
create policy "organizations_select_own" on public.organizations
  for select to authenticated using (id = public.current_org_id());
drop policy if exists "organizations_update_admin" on public.organizations;
create policy "organizations_update_admin" on public.organizations
  for update to authenticated using (id = public.current_org_id() and public.is_admin())
  with check (id = public.current_org_id() and public.is_admin());

-- profiles
drop policy if exists "profiles_select_org" on public.profiles;
create policy "profiles_select_org" on public.profiles
  for select to authenticated using (organization_id = public.current_org_id());
drop policy if exists "profiles_insert_admin" on public.profiles;
create policy "profiles_insert_admin" on public.profiles
  for insert to authenticated with check (organization_id = public.current_org_id() and public.is_admin());
drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles
  for update to authenticated
  using (organization_id = public.current_org_id() and (id = auth.uid() or public.is_admin()))
  with check (organization_id = public.current_org_id());
drop policy if exists "profiles_delete_admin" on public.profiles;
create policy "profiles_delete_admin" on public.profiles
  for delete to authenticated using (organization_id = public.current_org_id() and public.is_admin());

-- products (admin manages product catalog)
drop policy if exists "products_select_org" on public.products;
create policy "products_select_org" on public.products
  for select to authenticated using (organization_id = public.current_org_id());
drop policy if exists "products_insert_admin" on public.products;
create policy "products_insert_admin" on public.products
  for insert to authenticated with check (organization_id = public.current_org_id() and public.is_admin());
drop policy if exists "products_update_admin" on public.products;
create policy "products_update_admin" on public.products
  for update to authenticated using (organization_id = public.current_org_id() and public.is_admin())
  with check (organization_id = public.current_org_id() and public.is_admin());
drop policy if exists "products_delete_admin" on public.products;
create policy "products_delete_admin" on public.products
  for delete to authenticated using (organization_id = public.current_org_id() and public.is_admin());

-- feedback
drop policy if exists "feedback_select_org" on public.feedback;
create policy "feedback_select_org" on public.feedback
  for select to authenticated using (organization_id = public.current_org_id());
drop policy if exists "feedback_insert_writer" on public.feedback;
create policy "feedback_insert_writer" on public.feedback
  for insert to authenticated with check (organization_id = public.current_org_id() and public.is_writer());
drop policy if exists "feedback_update_writer" on public.feedback;
create policy "feedback_update_writer" on public.feedback
  for update to authenticated using (organization_id = public.current_org_id() and public.is_writer())
  with check (organization_id = public.current_org_id() and public.is_writer());
drop policy if exists "feedback_delete_admin" on public.feedback;
create policy "feedback_delete_admin" on public.feedback
  for delete to authenticated using (organization_id = public.current_org_id() and public.is_admin());

-- incidents
drop policy if exists "incidents_select_org" on public.incidents;
create policy "incidents_select_org" on public.incidents
  for select to authenticated using (organization_id = public.current_org_id());
drop policy if exists "incidents_insert_writer" on public.incidents;
create policy "incidents_insert_writer" on public.incidents
  for insert to authenticated with check (organization_id = public.current_org_id() and public.is_writer());
drop policy if exists "incidents_update_writer" on public.incidents;
create policy "incidents_update_writer" on public.incidents
  for update to authenticated using (organization_id = public.current_org_id() and public.is_writer())
  with check (organization_id = public.current_org_id() and public.is_writer());
drop policy if exists "incidents_delete_admin" on public.incidents;
create policy "incidents_delete_admin" on public.incidents
  for delete to authenticated using (organization_id = public.current_org_id() and public.is_admin());

-- incident_feedback_links (tenant scope derived from the incident and feedback rows)
drop policy if exists "links_select_org" on public.incident_feedback_links;
create policy "links_select_org" on public.incident_feedback_links
  for select to authenticated using (
    exists (select 1 from public.incidents i where i.id = incident_id and i.organization_id = public.current_org_id())
  );
drop policy if exists "links_insert_writer" on public.incident_feedback_links;
create policy "links_insert_writer" on public.incident_feedback_links
  for insert to authenticated with check (
    public.is_writer()
    and exists (select 1 from public.incidents i where i.id = incident_id and i.organization_id = public.current_org_id())
    and exists (select 1 from public.feedback f where f.id = feedback_id and f.organization_id = public.current_org_id())
  );
drop policy if exists "links_delete_writer" on public.incident_feedback_links;
create policy "links_delete_writer" on public.incident_feedback_links
  for delete to authenticated using (
    public.is_writer()
    and exists (select 1 from public.incidents i where i.id = incident_id and i.organization_id = public.current_org_id())
  );

-- resolutions
drop policy if exists "resolutions_select_org" on public.resolutions;
create policy "resolutions_select_org" on public.resolutions
  for select to authenticated using (organization_id = public.current_org_id());
drop policy if exists "resolutions_insert_writer" on public.resolutions;
create policy "resolutions_insert_writer" on public.resolutions
  for insert to authenticated with check (
    organization_id = public.current_org_id() and public.is_writer()
    and exists (select 1 from public.incidents i where i.id = incident_id and i.organization_id = public.current_org_id())
  );
drop policy if exists "resolutions_update_writer" on public.resolutions;
create policy "resolutions_update_writer" on public.resolutions
  for update to authenticated using (organization_id = public.current_org_id() and public.is_writer())
  with check (organization_id = public.current_org_id() and public.is_writer());
drop policy if exists "resolutions_delete_admin" on public.resolutions;
create policy "resolutions_delete_admin" on public.resolutions
  for delete to authenticated using (organization_id = public.current_org_id() and public.is_admin());

-- investigations
drop policy if exists "investigations_select_org" on public.investigations;
create policy "investigations_select_org" on public.investigations
  for select to authenticated using (organization_id = public.current_org_id());
drop policy if exists "investigations_insert_writer" on public.investigations;
create policy "investigations_insert_writer" on public.investigations
  for insert to authenticated with check (
    organization_id = public.current_org_id() and public.is_writer()
    and exists (select 1 from public.incidents i where i.id = incident_id and i.organization_id = public.current_org_id())
  );
drop policy if exists "investigations_update_writer" on public.investigations;
create policy "investigations_update_writer" on public.investigations
  for update to authenticated using (organization_id = public.current_org_id() and public.is_writer())
  with check (organization_id = public.current_org_id() and public.is_writer());
drop policy if exists "investigations_delete_admin" on public.investigations;
create policy "investigations_delete_admin" on public.investigations
  for delete to authenticated using (organization_id = public.current_org_id() and public.is_admin());

-- memory_references: read-only for clients. Only Edge Functions (service role, after authz)
-- create or update synchronization state. Clients can never mark a memory "synced".
drop policy if exists "memory_references_select_org" on public.memory_references;
create policy "memory_references_select_org" on public.memory_references
  for select to authenticated using (organization_id = public.current_org_id());

-- activity_logs: read for the organization, append as yourself only.
drop policy if exists "activity_logs_select_org" on public.activity_logs;
create policy "activity_logs_select_org" on public.activity_logs
  for select to authenticated using (organization_id = public.current_org_id());
drop policy if exists "activity_logs_insert_self" on public.activity_logs;
create policy "activity_logs_insert_self" on public.activity_logs
  for insert to authenticated with check (organization_id = public.current_org_id() and actor_id = auth.uid());
