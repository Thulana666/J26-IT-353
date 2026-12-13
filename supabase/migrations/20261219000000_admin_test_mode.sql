-- Main Admin test mode: Pharmacy mode and Warehouse mode.
--
-- The platform owner (Main Admin) can switch the dashboard between three
-- modes without signing in to other accounts:
--
--   platform    (default) the platform console; no organization's records
--   pharmacy    the pharmacy workspace of "PharmaTwin Test Pharmacy", as its
--               manager, with every action
--   warehouse   the warehouse workspace of "PharmaTwin Test Warehouse", as its
--               manager, with every action, including deliveries (drivers,
--               trucks, devices, trips)
--
-- The two test organizations (organizations.is_test) are the owner's own
-- sandbox. Real pharmacies and warehouses stay private: a platform
-- administrator can only be a member of a test organization, and test and
-- real organizations cannot order from, ship to or return to each other.
-- Test organizations are left out of the platform totals.
--
-- Additive: two nullable/defaulted columns, new functions and triggers.
-- Nothing is dropped. Depends on 20261218000000_simplified_roles.sql.

-- ===========================================================================
-- 1. Columns
-- ===========================================================================

alter table public.organizations
  add column if not exists is_test boolean not null default false;

comment on column public.organizations.is_test is
  'Main Admin test organization (Pharmacy / Warehouse mode). Left out of platform totals; cannot trade with real organizations.';

alter table public.profiles
  add column if not exists workspace_mode text;

alter table public.profiles drop constraint if exists profiles_workspace_mode_check;
alter table public.profiles add constraint profiles_workspace_mode_check
  check (workspace_mode is null or workspace_mode in ('pharmacy', 'warehouse'));

comment on column public.profiles.workspace_mode is
  'Main Admin test mode: null (platform console), pharmacy or warehouse. Set only through set_workspace_mode().';

-- Only set_workspace_mode() changes the mode (it sets app.workspace_switch for
-- its own transaction); the SQL editor may too.
create or replace function public.profiles_guard_workspace_mode()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.workspace_mode is distinct from old.workspace_mode
     and coalesce(current_setting('app.workspace_switch', true), '') <> 'on'
     and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'workspace_mode can only be changed with set_workspace_mode()' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_workspace_mode on public.profiles;
create trigger profiles_guard_workspace_mode
  before update of workspace_mode on public.profiles
  for each row execute function public.profiles_guard_workspace_mode();

-- ===========================================================================
-- 2. Platform administrators belong to test organizations only
-- ===========================================================================

create or replace function public.memberships_guard_platform_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.profiles where id = new.user_id and platform_role is not null)
     and not exists (select 1 from public.organizations where id = new.organization_id and is_test) then
    raise exception 'Platform administrators can only belong to a test organization' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists organization_memberships_guard_platform_admin on public.organization_memberships;
create trigger organization_memberships_guard_platform_admin
  before insert or update of user_id, organization_id on public.organization_memberships
  for each row execute function public.memberships_guard_platform_admin();

-- A test organization stays a test organization, and a real one stays real.
create or replace function public.organizations_lock_is_test()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_test is distinct from old.is_test then
    raise exception 'An organization cannot become or stop being a test organization' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists organizations_lock_is_test on public.organizations;
create trigger organizations_lock_is_test
  before update of is_test on public.organizations
  for each row execute function public.organizations_lock_is_test();

-- ===========================================================================
-- 3. Test and real organizations do not trade
-- ===========================================================================

create or replace function public.is_test_pharmacy(p_pharmacy_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select o.is_test from public.pharmacies ph join public.organizations o on o.id = ph.organization_id
                   where ph.id = p_pharmacy_id), false);
$$;

create or replace function public.is_test_warehouse(p_warehouse_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select o.is_test from public.warehouses w join public.organizations o on o.id = w.organization_id
                   where w.id = p_warehouse_id), false);
$$;

-- assert_same_sandbox('<pharmacy column>', '<warehouse column>'): when both
-- are set, both belong to test organizations or neither does.
create or replace function public.assert_same_sandbox()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_row       jsonb := to_jsonb(new);
  v_pharmacy  uuid  := (v_row ->> tg_argv[0])::uuid;
  v_warehouse uuid  := (v_row ->> tg_argv[1])::uuid;
begin
  if v_pharmacy is not null and v_warehouse is not null
     and public.is_test_pharmacy(v_pharmacy) <> public.is_test_warehouse(v_warehouse) then
    raise exception 'Test organizations and real organizations cannot trade with each other' using errcode = '23514';
  end if;
  return new;
end;
$$;

do $$
declare
  spec text[];
begin
  foreach spec slice 1 in array array[
    ['pharmacies',      'id',          'warehouse_id'],
    ['purchase_orders', 'pharmacy_id', 'warehouse_id'],
    ['shipments',       'pharmacy_id', 'warehouse_id'],
    ['return_requests', 'pharmacy_id', 'warehouse_id']
  ]
  loop
    execute format('drop trigger if exists %1$s_same_sandbox on public.%1$I', spec[1]);
    execute format(
      'create trigger %1$s_same_sandbox before insert or update of %2$I, %3$I on public.%1$I
         for each row execute function public.assert_same_sandbox(%2$L, %3$L)',
      spec[1], spec[2], spec[3]);
  end loop;
end;
$$;

-- ===========================================================================
-- 4. Test organizations stay out of platform defaults and totals
-- ===========================================================================

-- The only active real warehouse organization, or an error (fleet default).
create or replace function public.sole_delivery_organization()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select array_agg(id) into v_ids from public.organizations
  where type = 'warehouse' and status = 'active' and not is_test;
  if coalesce(array_length(v_ids, 1), 0) <> 1 then
    raise exception 'Choose the warehouse (% active warehouses)', coalesce(array_length(v_ids, 1), 0)
      using errcode = '23514';
  end if;
  return v_ids[1];
end;
$$;

-- Platform totals: real organizations and their members only. Operational
-- figures are left out (the owner reads no pharmacy or warehouse records).
create or replace function public.platform_overview()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only platform administrators can see the platform overview' using errcode = '42501';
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
    'accounts', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'active', (select count(*) from public.profiles where status = 'active'),
      'suspended', (select count(*) from public.profiles where status = 'suspended'),
      'inactive', (select count(*) from public.profiles where status = 'inactive'),
      'platformAdmins', (select count(*) from public.profiles where platform_role is not null),
      'withoutOrganization', (
        select count(*) from public.profiles p
        where p.platform_role is null
          and not exists (select 1 from public.organization_memberships m where m.user_id = p.id)
      )
    ),
    'memberships', (
      select coalesce(jsonb_agg(jsonb_build_object('role', r.role, 'label', r.label, 'count', coalesce(n, 0))
                                order by r.organization_type, r.sort_order), '[]'::jsonb)
      from public.organization_roles r
      left join (
        select m.role, count(*) as n
        from public.organization_memberships m
        join public.organizations o on o.id = m.organization_id
        where m.status = 'active' and not o.is_test
        group by m.role
      ) m on m.role = r.role
      where r.organization_type in ('pharmacy', 'warehouse')
    ),
    'activity', jsonb_build_object(
      'activeEvents', (select count(*) from public.events where status = 'active'),
      'articles30Days', (select count(*) from public.event_articles where fetched_at > now() - interval '30 days')
    ),
    'auditEvents7Days', (select count(*) from public.audit_logs where created_at > now() - interval '7 days' and module = 'platform')
  );
end;
$$;

-- ===========================================================================
-- 5. Access summary: the Main Admin's mode
-- ===========================================================================

-- As before (20261215000000), plus:
--   workspaceMode   the Main Admin's mode: platform | pharmacy | warehouse
--   isTest          on organization: a test organization
-- In Pharmacy or Warehouse mode the Main Admin's state is 'active' with the
-- test organization's manager membership; platformRole stays 'main_admin'.
-- Other platform administrators' memberships are never used.
create or replace function public.user_access(p_user uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with p as (
    select id, email, full_name, status, platform_role,
           case when platform_role = 'main_admin' and status = 'active' then workspace_mode end as mode
    from public.profiles where id = p_user
  ),
  m as (
    select m.id, m.role, m.status, r.label, r.is_manager,
           o.id as org_id, o.name, o.type, o.status as org_status, o.status_reason, o.is_test
    from public.organization_memberships m
    join public.organization_roles r on r.role = m.role
    join public.organizations o on o.id = m.organization_id
    cross join p
    where m.user_id = p_user
      and (p.platform_role is null or (p.mode is not null and o.is_test and o.type = p.mode))
    order by (m.status = 'active' and o.status = 'active') desc, m.created_at
    limit 1
  )
  select jsonb_build_object(
    'userId', p.id,
    'email', p.email,
    'fullName', p.full_name,
    'profileStatus', p.status,
    'platformRole', case when p.status = 'active' then p.platform_role end,
    'workspaceMode', case when p.platform_role = 'main_admin' and p.status = 'active'
                          then coalesce(case when m.id is not null then p.mode end, 'platform') end,
    'state', case
      when p.status <> 'active' then 'inactive'
      when p.platform_role is not null and m.id is null then 'platform'
      when m.id is null then 'no_organization'
      when m.org_status <> 'active' then m.org_status
      when m.status <> 'active' then 'membership_' || m.status
      else 'active'
    end,
    'membership', case when m.id is not null then jsonb_build_object(
      'id', m.id, 'role', m.role, 'roleLabel', m.label, 'status', m.status, 'isManager', m.is_manager) end,
    'organization', case when m.id is not null then jsonb_build_object(
      'id', m.org_id, 'name', m.name, 'type', m.type, 'status', m.org_status, 'statusReason', m.status_reason,
      'isTest', m.is_test,
      'pharmacyId', (select ph.id from public.pharmacies ph where ph.organization_id = m.org_id order by ph.created_at limit 1),
      'warehouseId', (select w.id from public.warehouses w where w.organization_id = m.org_id order by w.created_at limit 1)) end
  )
  from p
  left join m on true;
$$;

-- The organization the signed-in user manages. For the Main Admin: the test
-- organization of the current mode.
create or replace function public.managed_organization()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_org uuid := ((public.user_access((select auth.uid())) -> 'organization') ->> 'id')::uuid;
begin
  if v_org is null or not public.is_org_manager(v_org) then
    raise exception 'Only an organization manager can do this' using errcode = '42501';
  end if;
  return v_org;
end;
$$;

-- ===========================================================================
-- 6. Switching mode
-- ===========================================================================

-- The test organization of a type, created on first use with its pharmacy or
-- warehouse record. The test pharmacy orders from the test warehouse.
create or replace function public.ensure_test_organization(p_type text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_org  uuid;
  v_name text := case p_type when 'pharmacy' then 'PharmaTwin Test Pharmacy' else 'PharmaTwin Test Warehouse' end;
  v_code text := case p_type when 'pharmacy' then 'PT-TEST-PHARMACY' else 'PT-TEST-WAREHOUSE' end;
  v_ph   uuid;
  v_wh   uuid;
begin
  if p_type not in ('pharmacy', 'warehouse') then
    raise exception 'Choose pharmacy or warehouse' using errcode = '22023';
  end if;

  select id into v_org from public.organizations where is_test and type = p_type order by created_at limit 1;
  if v_org is null then
    insert into public.organizations (name, type, status, is_test, contact_person, created_by, approved_at, approved_by, status_changed_at)
    values (v_name, p_type, 'active', true, 'Main Admin (test)', (select auth.uid()), now(), (select auth.uid()), now())
    returning id into v_org;

    if p_type = 'pharmacy' then
      insert into public.pharmacies (code, name, organization_id, address)
      values (v_code, v_name, v_org, 'Test data only');
    else
      insert into public.warehouses (code, name, organization_id, address)
      values (v_code, v_name, v_org, 'Test data only');
    end if;

    insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
    values ((select auth.uid()), 'platform', 'organization.test_created', 'organization', v_org, v_org, 'main_admin',
            jsonb_build_object('type', p_type, 'name', v_name));
  end if;

  -- Supplier link between the two test organizations, once both exist.
  select ph.id into v_ph from public.pharmacies ph join public.organizations o on o.id = ph.organization_id
  where o.is_test order by ph.created_at limit 1;
  select w.id into v_wh from public.warehouses w join public.organizations o on o.id = w.organization_id
  where o.is_test order by w.created_at limit 1;
  if v_ph is not null and v_wh is not null then
    update public.pharmacies set warehouse_id = v_wh where id = v_ph and warehouse_id is null;
  end if;

  return v_org;
end;
$$;

-- Switches the signed-in Main Admin to 'platform', 'pharmacy' or 'warehouse'
-- mode and returns the new access summary. Creates the test organization and
-- the Main Admin's manager membership on first use. Audited.
create or replace function public.set_workspace_mode(p_mode text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_old  text;
  v_mode text := nullif(p_mode, 'platform');
  v_org  uuid;
begin
  if not public.is_main_admin() then
    raise exception 'Only the Main Admin can switch modes' using errcode = '42501';
  end if;
  if v_mode is not null and v_mode not in ('pharmacy', 'warehouse') then
    raise exception 'Choose platform, pharmacy or warehouse mode' using errcode = '22023';
  end if;

  if v_mode is not null then
    v_org := public.ensure_test_organization(v_mode);
    insert into public.organization_memberships (user_id, organization_id, role, created_by)
    values (v_user, v_org, v_mode || '_manager', v_user)
    on conflict (user_id, organization_id) do update
      set role = excluded.role, status = 'active', updated_at = now();
  end if;

  select workspace_mode into v_old from public.profiles where id = v_user for update;
  if v_old is distinct from v_mode then
    perform set_config('app.workspace_switch', 'on', true);
    update public.profiles set workspace_mode = v_mode where id = v_user;
    perform set_config('app.workspace_switch', '', true);

    insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
    values (v_user, 'platform', 'workspace_mode.changed', 'profile', v_user, v_org, 'main_admin',
            jsonb_build_object('from', coalesce(v_old, 'platform'), 'to', coalesce(v_mode, 'platform')));
  end if;

  return public.user_access(v_user);
end;
$$;

-- ===========================================================================
-- 7. Grants
-- ===========================================================================

revoke all on function public.ensure_test_organization(text) from public, anon, authenticated;
revoke all on function public.set_workspace_mode(text) from public, anon;
grant execute on function public.set_workspace_mode(text) to authenticated;

revoke all on function public.is_test_pharmacy(uuid), public.is_test_warehouse(uuid) from public, anon;
grant execute on function public.is_test_pharmacy(uuid), public.is_test_warehouse(uuid) to authenticated, service_role;
