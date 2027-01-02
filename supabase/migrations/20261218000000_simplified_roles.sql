-- Multi-tenant platform: simplified roles.
--
-- Replaces parts of Phases 3 to 6 after review with the project owner:
--
--   1. One platform owner. The Main Admin (platform_role main_admin) controls
--      the platform: registration approval, organization and account status,
--      platform settings, counts. The Super Admin role is merged into it.
--      The owner reads no warehouse or pharmacy operational data, and the
--      audit log only for platform actions.
--   2. Pharmacy and warehouse admins (pharmacy_manager, warehouse_manager)
--      manage their own employees' access. The owner no longer changes
--      members' roles (admin_update_member is withdrawn).
--   3. Delivery is run by the warehouse. A driver is a warehouse member with
--      the role delivery_operator ("Driver"), added by the warehouse admin.
--      The warehouse owns its trucks, sensor devices and drivers and is the
--      carrier of its own shipments. Drivers see their own trips, never the
--      warehouse's stock. New delivery organizations cannot register.
--      Existing delivery organizations are merged into a warehouse and marked
--      deactivated (not deleted).
--   4. Inspection mode is removed: is_inspecting() is always false and the
--      start and end functions are withdrawn. The sessions table and its
--      history are kept.
--
-- No table, column or row is dropped. Depends on 20261214000000 .. 20261217000000.

-- ===========================================================================
-- 1. Roles catalogue: the driver role belongs to warehouses
-- ===========================================================================

update public.organization_roles
set organization_type = 'warehouse', label = 'Driver', sort_order = 3
where role = 'delivery_operator';

-- ===========================================================================
-- 2. Fleet and carrier reference warehouse organizations
-- ===========================================================================

do $$
declare
  spec text[];
begin
  foreach spec slice 1 in array array[
    ['shipments',          'delivery_organization_id'],
    ['cold_chain_drivers', 'organization_id'],
    ['cold_chain_trucks',  'organization_id'],
    ['cold_chain_devices', 'organization_id']
  ]
  loop
    execute format('drop trigger if exists %1$s_org_type on public.%1$I', spec[1]);
    execute format(
      'create trigger %1$s_org_type before insert or update of %2$I on public.%1$I
         for each row execute function public.assert_organization_type(%2$L, %3$L)',
      spec[1], spec[2], 'warehouse');
  end loop;
end;
$$;

-- ===========================================================================
-- 3. Move existing delivery organizations into a warehouse
-- ===========================================================================

-- Target for each delivery organization: the warehouse organization whose
-- shipments it carried most, otherwise the oldest active warehouse
-- organization. Drivers, trucks and devices move there; driver accounts become
-- its drivers, delivery managers its warehouse staff (the warehouse admin can
-- promote them). A member already in the target keeps that membership and the
-- delivery membership is deactivated. Every shipment's carrier becomes its
-- own warehouse's organization.
do $$
declare
  d        record;
  v_target uuid;
  v_name   text;
begin
  for d in select id, name from public.organizations where type = 'delivery' and status <> 'deactivated' loop
    select w.organization_id into v_target
    from public.shipments s
    join public.warehouses w on w.id = s.warehouse_id
    join public.organizations o on o.id = w.organization_id and o.status = 'active'
    where s.delivery_organization_id = d.id
    group by w.organization_id
    order by count(*) desc, w.organization_id
    limit 1;

    if v_target is null then
      select id into v_target from public.organizations
      where type = 'warehouse' and status = 'active' order by created_at, id limit 1;
    end if;
    if v_target is null then
      -- Nothing to take over (for example a fresh database): just retire it.
      if exists (select 1 from public.cold_chain_drivers where organization_id = d.id)
         or exists (select 1 from public.cold_chain_trucks where organization_id = d.id)
         or exists (select 1 from public.cold_chain_devices where organization_id = d.id)
         or exists (select 1 from public.organization_memberships where organization_id = d.id) then
        raise exception 'No active warehouse organization to take over the fleet of %', d.name;
      end if;
      update public.organizations
      set status = 'deactivated', status_reason = 'Deliveries are run by the warehouse.', status_changed_at = now()
      where id = d.id;
      continue;
    end if;
    select name into v_name from public.organizations where id = v_target;

    update public.cold_chain_drivers set organization_id = v_target where organization_id = d.id;
    update public.cold_chain_trucks  set organization_id = v_target where organization_id = d.id;
    update public.cold_chain_devices set organization_id = v_target where organization_id = d.id;

    update public.organization_memberships m
    set status = 'deactivated', updated_at = now()
    where m.organization_id = d.id
      and exists (select 1 from public.organization_memberships t where t.user_id = m.user_id and t.organization_id = v_target);

    update public.organization_memberships
    set organization_id = v_target,
        role = case when role = 'delivery_operator' then 'delivery_operator' else 'warehouse_staff' end,
        updated_at = now()
    where organization_id = d.id and status <> 'deactivated';

    update public.organizations
    set status = 'deactivated',
        status_reason = 'Merged into ' || v_name || ': deliveries are now run by the warehouse.',
        status_changed_at = now()
    where id = d.id;

    insert into public.audit_logs (module, action, entity_type, entity_id, organization_id, actor_role, details)
    values ('platform', 'organization.merged', 'organization', d.id, d.id, 'system',
            jsonb_build_object('into', v_target, 'intoName', v_name, 'reason', 'Delivery is run by the warehouse'));
  end loop;
end;
$$;

-- The carrier of a shipment is its warehouse.
update public.shipments s
set delivery_organization_id = w.organization_id
from public.warehouses w
where w.id = s.warehouse_id
  and s.delivery_organization_id is distinct from w.organization_id;

update public.shipments s
set delivery_organization_id = null
where s.warehouse_id is null
  and s.delivery_organization_id is not null
  and not exists (select 1 from public.organizations o where o.id = s.delivery_organization_id and o.type = 'warehouse');

-- ===========================================================================
-- 4. Writers: fleet defaults and the carrier check follow the warehouse
-- ===========================================================================

-- The only active warehouse organization, or an error. Kept under its old name
-- for the fleet default trigger; the backend passes the organization itself.
create or replace function public.sole_delivery_organization()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select array_agg(id) into v_ids from public.organizations where type = 'warehouse' and status = 'active';
  if coalesce(array_length(v_ids, 1), 0) <> 1 then
    raise exception 'Choose the warehouse (% active warehouses)', coalesce(array_length(v_ids, 1), 0)
      using errcode = '23514';
  end if;
  return v_ids[1];
end;
$$;

-- When monitoring starts the carrier is the shipment's warehouse; the driver,
-- truck and device must belong to it.
create or replace function public.cold_chain_shipments_check_carrier()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_carrier uuid;
  v_org     uuid;
  v_name    text;
begin
  select coalesce(w.organization_id, s.delivery_organization_id) into v_carrier
  from public.shipments s
  left join public.warehouses w on w.id = s.warehouse_id
  where s.id = new.shipment_id
  for update of s;

  if v_carrier is null and new.device_id is not null then
    select organization_id into v_carrier from public.cold_chain_devices where id = new.device_id;
  end if;
  v_carrier := coalesce(v_carrier, public.sole_delivery_organization());
  update public.shipments set delivery_organization_id = v_carrier
  where id = new.shipment_id and delivery_organization_id is distinct from v_carrier;

  if new.driver_id is not null then
    select organization_id, full_name into v_org, v_name from public.cold_chain_drivers where id = new.driver_id;
    if v_org is distinct from v_carrier then
      raise exception 'Driver % belongs to another warehouse', v_name using errcode = '23514';
    end if;
  end if;
  if new.truck_id is not null then
    select organization_id, registration_number into v_org, v_name from public.cold_chain_trucks where id = new.truck_id;
    if v_org is distinct from v_carrier then
      raise exception 'Truck % belongs to another warehouse', v_name using errcode = '23514';
    end if;
  end if;
  if new.device_id is not null then
    select organization_id, device_code into v_org, v_name from public.cold_chain_devices where id = new.device_id;
    if v_org is distinct from v_carrier then
      raise exception 'Device % belongs to another warehouse', v_name using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

-- ===========================================================================
-- 5. Drivers do not see the warehouse's stock
-- ===========================================================================

-- Warehouse operations (stock, storage, orders, movements, scans): the
-- warehouse's managers and staff, not its drivers.
create or replace function public.can_access_warehouse(p_warehouse_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.warehouses w
    where w.id = p_warehouse_id
      and public.has_org_role(w.organization_id, array['warehouse_manager', 'warehouse_staff'])
  );
$$;

create or replace function public.is_warehouse_staff()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    join public.organizations o on o.id = m.organization_id
    join public.profiles p on p.id = m.user_id
    where m.user_id = (select auth.uid())
      and o.type = 'warehouse'
      and m.role in ('warehouse_manager', 'warehouse_staff')
      and m.status = 'active'
      and o.status = 'active'
      and p.status = 'active'
  );
$$;

-- ===========================================================================
-- 6. Registration: pharmacies and warehouses only
-- ===========================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reg    jsonb := new.raw_user_meta_data -> 'registration';
  v_type   text;
  v_name   text;
  v_status text;
  v_org    uuid;
  v_code   text;
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''));

  if v_reg is null or jsonb_typeof(v_reg) <> 'object' then
    return new;
  end if;

  v_type := v_reg ->> 'type';
  -- Delivery is run by the warehouse (drivers are warehouse members): only
  -- pharmacies and warehouses register.
  if v_type is null or v_type not in ('pharmacy', 'warehouse') then
    raise exception 'Choose a pharmacy or warehouse organization' using errcode = '22023';
  end if;
  v_name := btrim(coalesce(v_reg ->> 'name', ''));
  v_status := case when public.registration_requires_approval() then 'pending' else 'active' end;

  insert into public.organizations (
    name, type, status, registration_number, contact_person, email, phone, address,
    created_by, approved_at, status_changed_at
  ) values (
    v_name, v_type, v_status,
    nullif(btrim(v_reg ->> 'registration_number'), ''),
    nullif(btrim(coalesce(v_reg ->> 'contact_person', new.raw_user_meta_data ->> 'full_name')), ''),
    new.email,
    nullif(btrim(v_reg ->> 'phone'), ''),
    nullif(btrim(v_reg ->> 'address'), ''),
    new.id,
    case when v_status = 'active' then now() end,
    now()
  )
  returning id into v_org;

  insert into public.organization_memberships (user_id, organization_id, role, created_by)
  values (new.id, v_org, v_type || '_manager', new.id);

  v_code := upper(left(v_type, 2)) || '-' || upper(left(replace(v_org::text, '-', ''), 8));
  if v_type = 'pharmacy' then
    insert into public.pharmacies (code, name, organization_id, address, phone, license_number)
    values (v_code, v_name, v_org, nullif(btrim(v_reg ->> 'address'), ''), nullif(btrim(v_reg ->> 'phone'), ''),
            nullif(btrim(v_reg ->> 'registration_number'), ''));
  elsif v_type = 'warehouse' then
    insert into public.warehouses (code, name, organization_id, address)
    values (v_code, v_name, v_org, nullif(btrim(v_reg ->> 'address'), ''));
  end if;

  insert into public.audit_logs (actor_id, module, action, entity_type, entity_id, organization_id, actor_role, details)
  values (new.id, 'platform', 'organization.registered', 'organization', v_org, v_org, v_type || '_manager',
          jsonb_build_object('type', v_type, 'name', v_name, 'status', v_status));
  return new;
end;
$$;

-- ===========================================================================
-- 7. One platform owner
-- ===========================================================================

-- The SQL editor (database owner) may change platform_role; the guard trigger
-- allows it.
update public.profiles set platform_role = 'main_admin' where platform_role = 'super_admin';

alter table public.profiles drop constraint if exists profiles_platform_role_check;
alter table public.profiles add constraint profiles_platform_role_check
  check (platform_role is null or platform_role = 'main_admin');

create or replace function public.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select false;
$$;

-- Platform settings are the owner's.
create or replace function public.set_platform_setting(p_key text, p_value jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb;
begin
  if not public.is_main_admin() then
    raise exception 'Only the Main Admin can change platform settings' using errcode = '42501';
  end if;
  select value into v_old from public.platform_settings where key = p_key for update;
  if v_old is null then
    raise exception 'Unknown setting %', p_key using errcode = 'P0002';
  end if;
  if p_key = 'registration_requires_approval' and jsonb_typeof(p_value) <> 'boolean' then
    raise exception 'registration_requires_approval must be true or false' using errcode = '22023';
  end if;
  if p_key = 'inspection_session_minutes'
     and (jsonb_typeof(p_value) <> 'number' or (p_value)::numeric not between 5 and 480) then
    raise exception 'inspection_session_minutes must be between 5 and 480' using errcode = '22023';
  end if;

  update public.platform_settings
  set value = p_value, updated_by = (select auth.uid()), updated_at = now()
  where key = p_key;

  insert into public.audit_logs (actor_id, module, action, entity_type, actor_role, details)
  values ((select auth.uid()), 'platform', 'setting.changed', 'platform_setting', 'main_admin',
          jsonb_build_object('key', p_key, 'from', v_old, 'to', p_value));
end;
$$;

-- Organization admins manage their employees; the owner does not.
revoke execute on function public.admin_update_member(uuid, text, text, text) from authenticated;

-- The owner reads platform actions in the audit log; organization admins read
-- their organization's entries.
drop policy if exists "Main admins and managers can read" on public.audit_logs;
drop policy if exists "Owner and managers can read" on public.audit_logs;
create policy "Owner and managers can read" on public.audit_logs
  for select to authenticated
  using (((select public.is_main_admin()) and module = 'platform') or public.can_read_org_as_manager(organization_id));

-- ===========================================================================
-- 8. No inspection mode
-- ===========================================================================

-- Kept with its signature because policies call it (through can_read_org).
create or replace function public.is_inspecting(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select false;
$$;

update public.admin_inspection_sessions
set ended_at = least(now(), expires_at), end_reason = case when expires_at <= now() then 'expired' else 'ended' end
where ended_at is null;

revoke execute on function public.start_inspection(uuid, text), public.end_inspection() from authenticated;
