-- Multi-tenant platform, step 4 of 6: constraints, type checks and indexes.
-- DRAFT for review (Phase 2). Not applied.
--
-- Runs after the backfill (step 3). The NOT NULL constraints below fail, and
-- nothing is changed, if any row was left without an organization.
--
-- Backend routes that create pharmacies, warehouses, drivers, trucks or
-- devices must set organization_id from this step on (changed in Phase 3).

-- ---------------------------------------------------------------------------
-- Required organizations
-- ---------------------------------------------------------------------------

alter table public.pharmacies         alter column organization_id set not null;
alter table public.warehouses         alter column organization_id set not null;
alter table public.cold_chain_drivers alter column organization_id set not null;
alter table public.cold_chain_trucks  alter column organization_id set not null;
alter table public.cold_chain_devices alter column organization_id set not null;
-- shipments.delivery_organization_id stays nullable: a shipment has no carrier
-- until the warehouse hands it to a delivery organization.

-- ---------------------------------------------------------------------------
-- Organization type checks
-- ---------------------------------------------------------------------------

-- assert_organization_type('<column>', '<type>'): the column, when set,
-- references an organization of that type.
create or replace function public.assert_organization_type()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_org uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
begin
  if v_org is not null and not exists (
    select 1 from public.organizations where id = v_org and type = tg_argv[1]
  ) then
    raise exception '%.% must reference a % organization', tg_table_name, tg_argv[0], tg_argv[1]
      using errcode = '23514';
  end if;
  return new;
end;
$$;

do $$
declare
  spec text[];
begin
  foreach spec slice 1 in array array[
    ['pharmacies',         'organization_id',          'pharmacy'],
    ['warehouses',         'organization_id',          'warehouse'],
    ['shipments',          'delivery_organization_id', 'delivery'],
    ['cold_chain_drivers', 'organization_id',          'delivery'],
    ['cold_chain_trucks',  'organization_id',          'delivery'],
    ['cold_chain_devices', 'organization_id',          'delivery']
  ]
  loop
    execute format('drop trigger if exists %1$s_org_type on public.%1$I', spec[1]);
    execute format(
      'create trigger %1$s_org_type before insert or update of %2$I on public.%1$I
         for each row execute function public.assert_organization_type(%2$L, %3$L)',
      spec[1], spec[2], spec[3]);
  end loop;
end;
$$;

-- An organization's type cannot change once it owns pharmacies, warehouses,
-- fleet, shipments or memberships.
create or replace function public.organizations_lock_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.type is distinct from old.type and (
       exists (select 1 from public.pharmacies where organization_id = old.id)
    or exists (select 1 from public.warehouses where organization_id = old.id)
    or exists (select 1 from public.cold_chain_drivers where organization_id = old.id)
    or exists (select 1 from public.cold_chain_trucks where organization_id = old.id)
    or exists (select 1 from public.cold_chain_devices where organization_id = old.id)
    or exists (select 1 from public.shipments where delivery_organization_id = old.id)
    or exists (select 1 from public.organization_memberships where organization_id = old.id)
  ) then
    raise exception 'The type of an organization in use cannot change' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists organizations_lock_type on public.organizations;
create trigger organizations_lock_type
  before update of type on public.organizations
  for each row execute function public.organizations_lock_type();

-- ---------------------------------------------------------------------------
-- Audit log: organization from the pharmacy when the writer leaves it empty
-- ---------------------------------------------------------------------------

-- pharmacy_audit() and the backend audit helpers keep working unchanged.
create or replace function public.audit_logs_set_organization()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is null and new.pharmacy_id is not null then
    select organization_id into new.organization_id from public.pharmacies where id = new.pharmacy_id;
  end if;
  return new;
end;
$$;

drop trigger if exists audit_logs_set_organization on public.audit_logs;
create trigger audit_logs_set_organization
  before insert on public.audit_logs
  for each row execute function public.audit_logs_set_organization();

-- Insert only for every API role: no update or delete grants exist for
-- anon/authenticated (made explicit here). The service role keeps its grant
-- because "on delete set null" foreign keys update rows.
revoke update, delete on public.audit_logs from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Indexes for the new foreign keys and policy lookups
-- ---------------------------------------------------------------------------

create index if not exists pharmacies_organization_idx         on public.pharmacies (organization_id);
create index if not exists warehouses_organization_idx         on public.warehouses (organization_id);
create index if not exists shipments_delivery_organization_idx on public.shipments (delivery_organization_id);
create index if not exists shipments_warehouse_idx             on public.shipments (warehouse_id);
create index if not exists purchase_orders_warehouse_idx       on public.purchase_orders (warehouse_id);
create index if not exists return_requests_warehouse_idx       on public.return_requests (warehouse_id);
create index if not exists cold_chain_drivers_organization_idx on public.cold_chain_drivers (organization_id);
create index if not exists cold_chain_trucks_organization_idx  on public.cold_chain_trucks (organization_id);
create index if not exists cold_chain_devices_organization_idx on public.cold_chain_devices (organization_id);
create index if not exists warehouse_scan_events_warehouse_idx on public.warehouse_scan_events (warehouse_id, created_at desc);
create index if not exists audit_logs_organization_idx         on public.audit_logs (organization_id, created_at desc);
create index if not exists organization_memberships_user_idx   on public.organization_memberships (user_id, status);
