-- Role model clean-up: six roles, one source of truth.
--
--   Role              Stored as
--   Platform admin    profiles.platform_role = 'main_admin'
--   Pharmacy admin    organization_memberships.role = 'pharmacy_manager'
--   Pharmacy staff    organization_memberships.role = 'pharmacy_staff'
--   Warehouse admin   organization_memberships.role = 'warehouse_manager'
--   Warehouse staff   organization_memberships.role = 'warehouse_staff'
--   Warehouse driver  organization_memberships.role = 'delivery_operator'
--
-- The stored keys do not change (policies, functions and the four components
-- use them, and older code that does not know a renamed driver key would treat
-- a driver as warehouse staff). Only the labels people read change.
--
-- What was wrong, and is fixed here:
--   1. profiles.role, pharmacy_id and warehouse_id were left over from before
--      organizations existed. Nothing authorized from them, but they still held
--      old values that contradicted the person's real role (a warehouse admin
--      stored as 'admin', pharmacy admins as 'user'). They are now a read-only
--      summary that the database keeps in step with the membership.
--   2. The platform admin could read every account and membership. They now
--      read organizations only.
--   3. Nothing stopped two admins from removing each other at the same moment,
--      a removed member from being switched back on while working elsewhere, or
--      an organization member from being made a platform admin.
--
-- No table, column or row is removed. Depends on 20261220000000_remove_member.sql.

-- ===========================================================================
-- 1. Labels
-- ===========================================================================

update public.organization_roles r
set label = v.label
from (values
  ('pharmacy_manager',  'Pharmacy admin'),
  ('pharmacy_staff',    'Pharmacy staff'),
  ('warehouse_manager', 'Warehouse admin'),
  ('warehouse_staff',   'Warehouse staff'),
  ('delivery_operator', 'Warehouse driver')
) as v (role, label)
where r.role = v.role and r.label is distinct from v.label;

update public.organizations
set contact_person = 'Platform admin (test)'
where is_test and contact_person = 'Main Admin (test)';

-- ===========================================================================
-- 2. profiles.role, pharmacy_id, warehouse_id: a summary of the real role
-- ===========================================================================

-- What the three columns must say for a user. 'user' means no organization.
create or replace function public.profile_role_summary(
  p_user uuid, p_platform_role text,
  out role text, out pharmacy_id uuid, out warehouse_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_key text;
begin
  if p_platform_role is not null then
    role := 'platform_admin';
    return;
  end if;

  select m.organization_id, m.role into v_org, v_key
  from public.organization_memberships m
  where m.user_id = p_user and m.status <> 'deactivated'
  order by (m.status = 'active') desc, m.created_at
  limit 1;

  role := case v_key
    when 'pharmacy_manager'  then 'pharmacy_admin'
    when 'pharmacy_staff'    then 'pharmacy_staff'
    when 'warehouse_manager' then 'warehouse_admin'
    when 'warehouse_staff'   then 'warehouse_staff'
    when 'delivery_operator' then 'warehouse_driver'
    else 'user'
  end;
  if role like 'pharmacy%' then
    select ph.id into pharmacy_id from public.pharmacies ph where ph.organization_id = v_org order by ph.created_at limit 1;
  elsif role like 'warehouse%' then
    select w.id into warehouse_id from public.warehouses w where w.organization_id = v_org order by w.created_at limit 1;
  end if;
end;
$$;

-- Fills the summary on every write and refuses a hand-written value, so the
-- columns cannot disagree with the membership whoever writes them.
create or replace function public.profiles_keep_role_summary()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v record;
begin
  select * into v from public.profile_role_summary(new.id, new.platform_role);
  if tg_op = 'UPDATE' and (
       (new.role is distinct from old.role and new.role is distinct from v.role)
    or (new.pharmacy_id is distinct from old.pharmacy_id and new.pharmacy_id is distinct from v.pharmacy_id)
    or (new.warehouse_id is distinct from old.warehouse_id and new.warehouse_id is distinct from v.warehouse_id)
  ) then
    raise exception 'profiles.role, pharmacy_id and warehouse_id follow organization_memberships and cannot be set directly'
      using errcode = '42501', hint = 'An organization admin changes roles on the Staff page.';
  end if;
  new.role := v.role;
  new.pharmacy_id := v.pharmacy_id;
  new.warehouse_id := v.warehouse_id;
  return new;
end;
$$;

-- Replaced by the summary trigger.
drop trigger if exists profiles_clear_warehouse_for_other_roles on public.profiles;
alter table public.profiles drop constraint if exists profiles_role_check;

drop trigger if exists profiles_keep_role_summary on public.profiles;
create trigger profiles_keep_role_summary
  before insert or update of role, pharmacy_id, warehouse_id, platform_role on public.profiles
  for each row execute function public.profiles_keep_role_summary();

create or replace function public.sync_profile_role(p_user uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.profiles p
  set role = s.role, pharmacy_id = s.pharmacy_id, warehouse_id = s.warehouse_id
  from public.profiles cur
  cross join lateral public.profile_role_summary(cur.id, cur.platform_role) s
  where cur.id = p_user and p.id = cur.id
    and (p.role, p.pharmacy_id, p.warehouse_id) is distinct from (s.role, s.pharmacy_id, s.warehouse_id);
$$;

create or replace function public.memberships_sync_profile()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' then
    perform public.sync_profile_role(old.user_id);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.user_id <> old.user_id) then
    perform public.sync_profile_role(new.user_id);
  end if;
  return null;
end;
$$;

drop trigger if exists organization_memberships_sync_profile on public.organization_memberships;
create trigger organization_memberships_sync_profile
  after insert or update or delete on public.organization_memberships
  for each row execute function public.memberships_sync_profile();

-- Sign-up writes the membership before the pharmacy or warehouse row.
create or replace function public.org_sites_sync_profiles()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.sync_profile_role(m.user_id)
  from public.organization_memberships m
  where m.organization_id = new.organization_id;
  return null;
end;
$$;

drop trigger if exists pharmacies_sync_profiles on public.pharmacies;
create trigger pharmacies_sync_profiles
  after insert or update of organization_id on public.pharmacies
  for each row execute function public.org_sites_sync_profiles();
drop trigger if exists warehouses_sync_profiles on public.warehouses;
create trigger warehouses_sync_profiles
  after insert or update of organization_id on public.warehouses
  for each row execute function public.org_sites_sync_profiles();

-- Existing accounts. Access does not change: it already came from memberships.
select public.sync_profile_role(id) from public.profiles;

alter table public.profiles add constraint profiles_role_check
  check (role in ('platform_admin', 'pharmacy_admin', 'pharmacy_staff',
                  'warehouse_admin', 'warehouse_staff', 'warehouse_driver', 'user'));
alter table public.profiles drop constraint if exists profiles_role_consistent;
alter table public.profiles add constraint profiles_role_consistent check (
  (role = 'platform_admin') = (platform_role is not null)
  and (pharmacy_id is null or role in ('pharmacy_admin', 'pharmacy_staff'))
  and (warehouse_id is null or role in ('warehouse_admin', 'warehouse_staff', 'warehouse_driver'))
);

comment on column public.profiles.role is
  'Read-only summary of the person''s role, kept by the database from organization_memberships and platform_role. ''user'' = no organization. Access is decided from the membership, not from this column.';
comment on column public.profiles.pharmacy_id is 'Read-only summary: the pharmacy of the person''s organization.';
comment on column public.profiles.warehouse_id is 'Read-only summary: the warehouse of the person''s organization.';
comment on column public.profiles.platform_role is
  'main_admin = Platform admin. Set only from the SQL editor.';

-- The backend no longer writes any of these.
revoke update (role, status, pharmacy_id) on public.profiles from service_role;

-- ===========================================================================
-- 3. States that must not happen
-- ===========================================================================

-- As before (only the SQL editor sets platform_role), and a platform admin is
-- not also a member of a real organization.
create or replace function public.profiles_guard_platform_role()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.platform_role is not null)
     or (tg_op = 'UPDATE' and new.platform_role is distinct from old.platform_role) then
    if current_user not in ('postgres', 'supabase_admin') then
      raise exception 'platform_role can only be changed from the SQL editor' using errcode = '42501';
    end if;
    if new.platform_role is not null and exists (
      select 1 from public.organization_memberships m
      join public.organizations o on o.id = m.organization_id
      where m.user_id = new.id and m.status <> 'deactivated' and not o.is_test
    ) then
      raise exception 'This account works in an organization. Remove it there before making it a platform admin'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- One organization per person (removed memberships are history). The platform
-- admin belongs to both test organizations.
create or replace function public.memberships_one_organization()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_platform_role text;
begin
  if new.status = 'deactivated' then
    return new;
  end if;
  -- Locks the account, so two organizations cannot add it at the same moment.
  select platform_role into v_platform_role from public.profiles where id = new.user_id for update;
  if v_platform_role is null and exists (
    select 1 from public.organization_memberships
    where user_id = new.user_id and id <> new.id
      and organization_id <> new.organization_id and status <> 'deactivated'
  ) then
    raise exception 'This account already belongs to an organization' using errcode = '23505';
  end if;
  return new;
end;
$$;

drop trigger if exists organization_memberships_one_organization on public.organization_memberships;
create trigger organization_memberships_one_organization
  before insert or update of user_id, organization_id, status on public.organization_memberships
  for each row execute function public.memberships_one_organization();

-- An organization in use keeps at least one active admin. A rejected or
-- deactivated organization may lose its last one (for example to delete the
-- account).
create or replace function public.memberships_keep_last_admin()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
begin
  if old.status <> 'active'
     or not exists (select 1 from public.organization_roles where role = old.role and is_manager) then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.status = 'active'
     and new.organization_id = old.organization_id and new.user_id = old.user_id
     and exists (select 1 from public.organization_roles where role = new.role and is_manager) then
    return new;
  end if;

  -- Locks the organization: two admins removing each other run one by one.
  select status into v_status from public.organizations where id = old.organization_id for update;
  if v_status in ('pending', 'active', 'suspended') and not exists (
    select 1
    from public.organization_memberships m
    join public.organization_roles r on r.role = m.role and r.is_manager
    join public.profiles p on p.id = m.user_id and p.status = 'active'
    where m.organization_id = old.organization_id and m.id <> old.id and m.status = 'active'
  ) then
    raise exception 'An organization needs at least one admin. Make someone else an admin first' using errcode = '23514';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists organization_memberships_keep_last_admin on public.organization_memberships;
create trigger organization_memberships_keep_last_admin
  before update of user_id, organization_id, role, status or delete on public.organization_memberships
  for each row execute function public.memberships_keep_last_admin();

-- ===========================================================================
-- 4. Staff management by organization admins
-- ===========================================================================

create or replace function public.managed_organization()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid := ((public.user_access((select auth.uid())) -> 'organization') ->> 'id')::uuid;
begin
  if v_org is null or not public.is_org_manager(v_org) then
    raise exception 'Only an organization admin can do this' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

-- As in 20261220000000, with the sign-up page's current wording.
create or replace function public.org_add_member(p_email text, p_role text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org    uuid := public.managed_organization();
  v_user   public.profiles%rowtype;
  v_member uuid;
  v_action text := 'member.added';
begin
  select * into v_user from public.profiles where lower(email) = lower(btrim(p_email));
  if v_user.id is null then
    raise exception 'No account uses this email. Ask them to sign up with "Create a staff account", then add them.'
      using errcode = 'P0002';
  end if;
  if v_user.platform_role is not null then
    raise exception 'A platform admin cannot join an organization' using errcode = '42501';
  end if;
  if exists (select 1 from public.organization_memberships where user_id = v_user.id and status <> 'deactivated') then
    raise exception 'This account already belongs to an organization' using errcode = '23505';
  end if;

  select id into v_member from public.organization_memberships where user_id = v_user.id and organization_id = v_org;
  if v_member is not null then
    update public.organization_memberships
    set role = p_role, status = 'active', created_by = (select auth.uid())
    where id = v_member;
    v_action := 'member.readded';
  else
    insert into public.organization_memberships (user_id, organization_id, role, created_by)
    values (v_user.id, v_org, p_role, (select auth.uid()))
    returning id into v_member;
  end if;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values ((select auth.uid()), 'platform', v_action, 'organization_membership', v_member, v_org,
          (select role from public.organization_memberships where user_id = (select auth.uid()) and organization_id = v_org),
          jsonb_build_object('userId', v_user.id, 'email', v_user.email, 'role', p_role));
  return v_member;
end;
$$;

-- Role, and active or suspended. Removing is org_remove_member, and a removed
-- person comes back through org_add_member, which checks they are free. A
-- driver who gets another role is unlinked from the driver records, as when
-- they are removed.
create or replace function public.org_update_member(p_membership uuid, p_role text, p_status text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org      uuid := public.managed_organization();
  v_old      public.organization_memberships%rowtype;
  v_role     text;
  v_unlinked int := 0;
begin
  select * into v_old from public.organization_memberships
  where id = p_membership and organization_id = v_org
  for update;
  if v_old.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  if v_old.user_id = (select auth.uid()) then
    raise exception 'You cannot change your own role or status' using errcode = '42501';
  end if;
  if v_old.status = 'deactivated' then
    raise exception 'This person was removed. Add them again with their email' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'Choose active or suspended' using errcode = '22023';
  end if;
  v_role := coalesce(nullif(p_role, ''), v_old.role);

  update public.organization_memberships set role = v_role, status = p_status where id = p_membership;

  if v_old.role = 'delivery_operator' and v_role <> v_old.role then
    update public.cold_chain_drivers set profile_id = null
    where organization_id = v_org and profile_id = v_old.user_id;
    get diagnostics v_unlinked = row_count;
  end if;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values ((select auth.uid()), 'platform', 'member.updated', 'organization_membership', p_membership, v_org,
          (select role from public.organization_memberships where user_id = (select auth.uid()) and organization_id = v_org),
          jsonb_build_object('userId', v_old.user_id, 'from', jsonb_build_object('role', v_old.role, 'status', v_old.status),
                             'to', jsonb_build_object('role', v_role, 'status', p_status),
                             'driverRecordsUnlinked', v_unlinked));
end;
$$;

-- ===========================================================================
-- 5. The platform admin handles organizations, not their people
-- ===========================================================================

-- Everyone keeps their own profile and membership, and organization admins
-- keep their members (the platform admin does too, in the test organizations).
drop policy if exists "Main admins can read profiles" on public.profiles;
drop policy if exists "Main admins can read memberships" on public.organization_memberships;

-- Staff changes are in the organization's own audit log only.
drop policy if exists "Owner and managers can read" on public.audit_logs;
create policy "Owner and managers can read" on public.audit_logs
  for select to authenticated
  using (
    ((select public.is_main_admin()) and module = 'platform' and entity_type is distinct from 'organization_membership')
    or public.can_read_org_as_manager(organization_id)
  );

-- Accounts are managed by their organization's admin; the platform admin
-- suspends the organization.
revoke execute on function public.admin_set_user_status(uuid, text, text) from authenticated;

-- Organization and event totals only: no account or staff figures.
create or replace function public.platform_overview()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only a platform admin can see the platform overview' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'generatedAt', now(),
    'organizations', (
      select coalesce(jsonb_agg(jsonb_build_object('type', type, 'status', status, 'count', n)), '[]'::jsonb)
      from (select type, status, count(*) as n from public.organizations where not is_test group by type, status) o
    ),
    'registrations', jsonb_build_object(
      'pending', (select count(*) from public.organizations where status = 'pending' and not is_test),
      'last30Days', (select count(*) from public.organizations where created_at > now() - interval '30 days' and not is_test)
    ),
    'activity', jsonb_build_object(
      'activeEvents', (select count(*) from public.events where status = 'active'),
      'articles30Days', (select count(*) from public.event_articles where fetched_at > now() - interval '30 days')
    ),
    'auditEvents7Days', (
      select count(*) from public.audit_logs
      where created_at > now() - interval '7 days' and module = 'platform'
        and entity_type is distinct from 'organization_membership'
    )
  );
end;
$$;

-- ===========================================================================
-- 6. Grants: the new functions are internal
-- ===========================================================================

revoke all on function
  public.profile_role_summary(uuid, text),
  public.sync_profile_role(uuid),
  public.profiles_keep_role_summary(),
  public.memberships_sync_profile(),
  public.org_sites_sync_profiles(),
  public.memberships_one_organization(),
  public.memberships_keep_last_admin()
from public, anon, authenticated;
