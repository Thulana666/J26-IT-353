-- Multi-tenant platform, step 3 of 6: backfill existing data.
-- DRAFT for review (Phase 2). Not applied.
--
-- Safe to re-run: every step only fills what is still empty. Nothing is
-- deleted. updated_at of the touched rows is preserved (the set_updated_at
-- trigger is paused for the backfill updates only).
--
--   1. One organization per existing pharmacy and per existing warehouse
--      (status active; names and SAMPLE markers kept as they are).
--   2. One delivery organization, "PharmaTwin Research Delivery", owning every
--      existing driver, truck and device, and carrying every shipment that
--      already has cold-chain monitoring.
--   3. Memberships from the existing account roles:
--        pharmacy_staff  -> pharmacy_staff of their pharmacy's organization
--        warehouse_staff -> warehouse_staff of their warehouse's organization
--                           (the only warehouse when none is assigned)
--        driver          -> delivery_operator of the delivery organization
--                           (accounts linked to a cold_chain_drivers record)
--        admin, user     -> no membership, no platform role. Promote accounts
--                           with the SQL snippet given at the end of the task.
--      No manager memberships are invented; the Main Admin assigns managers.
--   4. audit_logs.organization_id from audit_logs.pharmacy_id.
--   5. warehouse_scan_events.warehouse_id from the scanned location or pick.

do $$
declare
  r          record;
  v_org      uuid;
  v_delivery uuid;
  v_count    int;
begin
  -- Pause updated_at for the backfill updates.
  alter table public.pharmacies         disable trigger pharmacies_set_updated_at;
  alter table public.warehouses         disable trigger warehouses_set_updated_at;
  alter table public.shipments          disable trigger shipments_set_updated_at;
  alter table public.cold_chain_drivers disable trigger cold_chain_drivers_set_updated_at;
  alter table public.cold_chain_trucks  disable trigger cold_chain_trucks_set_updated_at;
  alter table public.cold_chain_devices disable trigger cold_chain_devices_set_updated_at;

  -- 1. Pharmacies -----------------------------------------------------------
  for r in select * from public.pharmacies where organization_id is null order by created_at, id loop
    insert into public.organizations
      (name, type, status, registration_number, phone, address, approved_at, status_changed_at)
    values
      (r.name, 'pharmacy', case when r.is_active then 'active' else 'deactivated' end,
       r.license_number, r.phone, r.address, now(), now())
    returning id into v_org;
    update public.pharmacies set organization_id = v_org where id = r.id;
  end loop;

  -- 1. Warehouses -----------------------------------------------------------
  for r in select * from public.warehouses where organization_id is null order by created_at, id loop
    insert into public.organizations (name, type, status, address, approved_at, status_changed_at)
    values (r.name, 'warehouse', case when r.is_active then 'active' else 'deactivated' end,
            r.address, now(), now())
    returning id into v_org;
    update public.warehouses set organization_id = v_org where id = r.id;
  end loop;

  -- 2. Delivery organization for the existing fleet and monitored shipments --
  select id into v_delivery
  from public.organizations
  where type = 'delivery' and name = 'PharmaTwin Research Delivery'
  order by created_at
  limit 1;

  if v_delivery is null then
    insert into public.organizations (name, type, status, approved_at, status_changed_at)
    values ('PharmaTwin Research Delivery', 'delivery', 'active', now(), now())
    returning id into v_delivery;
  end if;

  update public.cold_chain_drivers set organization_id = v_delivery where organization_id is null;
  update public.cold_chain_trucks  set organization_id = v_delivery where organization_id is null;
  update public.cold_chain_devices set organization_id = v_delivery where organization_id is null;

  update public.shipments s
  set delivery_organization_id = v_delivery
  where s.delivery_organization_id is null
    and exists (select 1 from public.cold_chain_shipments c where c.shipment_id = s.id);

  -- 3. Memberships ----------------------------------------------------------
  insert into public.organization_memberships (user_id, organization_id, role)
  select p.id, ph.organization_id, 'pharmacy_staff'
  from public.profiles p
  join public.pharmacies ph on ph.id = p.pharmacy_id
  where p.role = 'pharmacy_staff'
  on conflict (user_id, organization_id) do nothing;

  insert into public.organization_memberships (user_id, organization_id, role)
  select p.id, w.organization_id, 'warehouse_staff'
  from public.profiles p
  join public.warehouses w
    on w.id = coalesce(
         p.warehouse_id,
         (select sole.id from public.warehouses sole where (select count(*) from public.warehouses) = 1))
  where p.role = 'warehouse_staff'
  on conflict (user_id, organization_id) do nothing;

  insert into public.organization_memberships (user_id, organization_id, role)
  select d.profile_id, d.organization_id, 'delivery_operator'
  from public.cold_chain_drivers d
  where d.profile_id is not null
  on conflict (user_id, organization_id) do nothing;

  select count(*) into v_count
  from public.profiles p
  where p.platform_role is null
    and not exists (select 1 from public.organization_memberships m where m.user_id = p.id);
  raise notice 'Accounts with no organization and no platform role after backfill: %', v_count;

  -- 4. Audit log --------------------------------------------------------------
  update public.audit_logs a
  set organization_id = ph.organization_id
  from public.pharmacies ph
  where a.organization_id is null and a.pharmacy_id = ph.id;

  -- 5. Warehouse scans --------------------------------------------------------
  update public.warehouse_scan_events e
  set warehouse_id = coalesce(
        (select z.warehouse_id
         from public.storage_locations l
         join public.warehouse_racks r2 on r2.id = l.rack_id
         join public.warehouse_zones z on z.id = r2.zone_id
         where l.id = e.storage_location_id),
        (select f.warehouse_id
         from public.warehouse_order_picks pk
         join public.warehouse_order_fulfilments f on f.id = pk.fulfilment_id
         where pk.id = e.pick_id),
        (select sole.id from public.warehouses sole where (select count(*) from public.warehouses) = 1))
  where e.warehouse_id is null;

  alter table public.pharmacies         enable trigger pharmacies_set_updated_at;
  alter table public.warehouses         enable trigger warehouses_set_updated_at;
  alter table public.shipments          enable trigger shipments_set_updated_at;
  alter table public.cold_chain_drivers enable trigger cold_chain_drivers_set_updated_at;
  alter table public.cold_chain_trucks  enable trigger cold_chain_trucks_set_updated_at;
  alter table public.cold_chain_devices enable trigger cold_chain_devices_set_updated_at;
end;
$$;
