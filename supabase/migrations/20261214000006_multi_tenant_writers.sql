-- Multi-tenant platform, step 7: organization columns for rows written by the
-- backend (service role) and by background jobs.
--
-- The backend and its schedulers write without a user session. These
-- triggers fill the new organization columns in the same transaction as the
-- write, so no writer can leave a row without its organization and existing
-- backend code keeps working unchanged:
--
--   pharmacies / warehouses        created without organization_id (legacy admin
--                                  routes) get a new active organization of the
--                                  right type, built from the row's own details.
--                                  Organizations registered through signup
--                                  (Phase 4) pass their organization_id instead.
--   cold_chain_drivers / trucks /  created without organization_id get the only
--   devices                        active delivery organization; with several, the
--                                  backend must pass it (an error says so).
--   shipments                      when monitoring starts (cold_chain_shipments row),
--                                  the carrier becomes the device's delivery
--                                  organization, else the only active one.
--   cold_chain_shipments           driver, truck and device must belong to the
--                                  shipment's carrier.
--   warehouse_scan_events          warehouse_id from the scanned location or pick.
--
-- Unchanged, reviewed: the ESP32 ingest function and the backend ingest
-- processor, the cold-chain risk scheduler (readings, alerts and predictions
-- take pharmacy_id from the shipment), the pharmacy forecast scheduler (rows
-- per pharmacy_id), the event pipeline (Component 1 rows are shared, not owned),
-- pharmacy_audit() and the backend audit helpers (audit_logs.organization_id
-- comes from pharmacy_id, step 4).

-- ---------------------------------------------------------------------------
-- Pharmacies and warehouses
-- ---------------------------------------------------------------------------

create or replace function public.ensure_entity_organization()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_type text := tg_argv[0];
  v_row  jsonb := to_jsonb(new);
begin
  if new.organization_id is null then
    insert into public.organizations
      (name, type, status, registration_number, phone, address, approved_at, status_changed_at)
    values
      (new.name, v_type,
       case when coalesce((v_row ->> 'is_active')::boolean, true) then 'active' else 'deactivated' end,
       v_row ->> 'license_number', v_row ->> 'phone', v_row ->> 'address', now(), now())
    returning id into new.organization_id;
  end if;
  return new;
end;
$$;

drop trigger if exists pharmacies_ensure_organization on public.pharmacies;
create trigger pharmacies_ensure_organization
  before insert on public.pharmacies
  for each row execute function public.ensure_entity_organization('pharmacy');

drop trigger if exists warehouses_ensure_organization on public.warehouses;
create trigger warehouses_ensure_organization
  before insert on public.warehouses
  for each row execute function public.ensure_entity_organization('warehouse');

-- Runs before the type check of step 4 (trigger names sort "ensure" < "org_type").

-- ---------------------------------------------------------------------------
-- Delivery fleet
-- ---------------------------------------------------------------------------

-- The only active delivery organization, or an error when there is none or
-- more than one (the caller must then say which).
create or replace function public.sole_delivery_organization()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select array_agg(id) into v_ids from public.organizations where type = 'delivery' and status = 'active';
  if coalesce(array_length(v_ids, 1), 0) <> 1 then
    raise exception 'Choose the delivery organization (% active delivery organizations)',
      coalesce(array_length(v_ids, 1), 0) using errcode = '23502';
  end if;
  return v_ids[1];
end;
$$;

revoke execute on function public.sole_delivery_organization() from public, anon, authenticated;
grant execute on function public.sole_delivery_organization() to service_role;

create or replace function public.default_delivery_organization()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is null then
    new.organization_id := public.sole_delivery_organization();
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['cold_chain_drivers', 'cold_chain_trucks', 'cold_chain_devices']
  loop
    execute format('drop trigger if exists %1$s_default_organization on public.%1$I', t);
    execute format(
      'create trigger %1$s_default_organization before insert on public.%1$I
         for each row execute function public.default_delivery_organization()', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shipments: carrier when monitoring starts; fleet must belong to the carrier
-- ---------------------------------------------------------------------------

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
  select delivery_organization_id into v_carrier from public.shipments where id = new.shipment_id for update;

  if v_carrier is null then
    if new.device_id is not null then
      select organization_id into v_carrier from public.cold_chain_devices where id = new.device_id;
    end if;
    v_carrier := coalesce(v_carrier, public.sole_delivery_organization());
    update public.shipments set delivery_organization_id = v_carrier where id = new.shipment_id;
  end if;

  if new.driver_id is not null then
    select organization_id, full_name into v_org, v_name from public.cold_chain_drivers where id = new.driver_id;
    if v_org is distinct from v_carrier then
      raise exception 'Driver % belongs to another delivery organization', v_name using errcode = '23514';
    end if;
  end if;
  if new.truck_id is not null then
    select organization_id, registration_number into v_org, v_name from public.cold_chain_trucks where id = new.truck_id;
    if v_org is distinct from v_carrier then
      raise exception 'Truck % belongs to another delivery organization', v_name using errcode = '23514';
    end if;
  end if;
  if new.device_id is not null then
    select organization_id, device_code into v_org, v_name from public.cold_chain_devices where id = new.device_id;
    if v_org is distinct from v_carrier then
      raise exception 'Device % belongs to another delivery organization', v_name using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists cold_chain_shipments_check_carrier on public.cold_chain_shipments;
create trigger cold_chain_shipments_check_carrier
  before insert or update of driver_id, truck_id, device_id on public.cold_chain_shipments
  for each row execute function public.cold_chain_shipments_check_carrier();

-- ---------------------------------------------------------------------------
-- Warehouse scans
-- ---------------------------------------------------------------------------

create or replace function public.warehouse_scan_events_set_warehouse()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.warehouse_id is null and new.storage_location_id is not null then
    select z.warehouse_id into new.warehouse_id
    from public.storage_locations l
    join public.warehouse_racks r on r.id = l.rack_id
    join public.warehouse_zones z on z.id = r.zone_id
    where l.id = new.storage_location_id;
  end if;
  if new.warehouse_id is null and new.pick_id is not null then
    select f.warehouse_id into new.warehouse_id
    from public.warehouse_order_picks p
    join public.warehouse_order_fulfilments f on f.id = p.fulfilment_id
    where p.id = new.pick_id;
  end if;
  return new;
end;
$$;

drop trigger if exists warehouse_scan_events_set_warehouse on public.warehouse_scan_events;
create trigger warehouse_scan_events_set_warehouse
  before insert on public.warehouse_scan_events
  for each row execute function public.warehouse_scan_events_set_warehouse();
