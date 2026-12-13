-- Multi-tenant platform, step 5 of 6: access helper functions.
-- DRAFT for review (Phase 2). Not applied.
--
-- All helpers are `stable security definer set search_path = ''`, so policies
-- stay short and the lookups do not depend on the caller's own row level
-- security (no policy recursion). Apply together with step 6.
--
-- Four existing helpers are redefined in place (same name and signature), so
-- every existing policy that uses them follows the new model at once:
--   is_admin()                 was: profiles.role = 'admin'
--                              now: active Main Admin (platform_role)
--   can_access_pharmacy(id)    was: admin, or pharmacy_staff of that pharmacy
--                              now: active member of the pharmacy's organization,
--                                   or a Main Admin inspecting it
--   is_warehouse_staff()       was: admin or warehouse_staff (any warehouse)
--                              now: active member of any warehouse organization
--                                   (no policy uses it after step 6)
--   is_trip_driver(shipment)   was: profiles.role = 'driver' linked to the trip's driver
--                              now: the linked account is an active member of the
--                                   driver's delivery organization
-- profiles.role is no longer read by row level security. The backend still
-- reads it until its middleware moves to memberships (Phase 3).

-- ---------------------------------------------------------------------------
-- Platform roles
-- ---------------------------------------------------------------------------

create or replace function public.current_platform_role()
returns text
language sql stable security definer set search_path = ''
as $$
  select p.platform_role
  from public.profiles p
  where p.id = (select auth.uid()) and p.status = 'active';
$$;

create or replace function public.is_main_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.current_platform_role() = 'main_admin', false);
$$;

create or replace function public.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(public.current_platform_role() = 'super_admin', false);
$$;

create or replace function public.is_platform_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.current_platform_role() is not null;
$$;

-- Kept for the existing "Admins can ..." policies (Component 1 and the shared
-- catalogue): writing shared reference data is a Main Admin task.
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_main_admin();
$$;

-- ---------------------------------------------------------------------------
-- Organization membership
-- ---------------------------------------------------------------------------

-- Active account, active membership, active (approved) organization.
create or replace function public.is_org_member(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    join public.organizations o on o.id = m.organization_id
    join public.profiles p on p.id = m.user_id
    where m.user_id = (select auth.uid())
      and m.organization_id = p_org
      and m.status = 'active'
      and o.status = 'active'
      and p.status = 'active'
  );
$$;

-- Any membership, whatever the organization's status: lets a pending,
-- rejected or suspended organization's users read their own organization row
-- for the status page, and nothing else.
create or replace function public.belongs_to_org(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    where m.user_id = (select auth.uid()) and m.organization_id = p_org
  );
$$;

create or replace function public.has_org_role(p_org uuid, p_roles text[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    join public.organizations o on o.id = m.organization_id
    join public.profiles p on p.id = m.user_id
    where m.user_id = (select auth.uid())
      and m.organization_id = p_org
      and m.role = any (p_roles)
      and m.status = 'active'
      and o.status = 'active'
      and p.status = 'active'
  );
$$;

create or replace function public.is_org_manager(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    join public.organization_roles r on r.role = m.role
    join public.organizations o on o.id = m.organization_id
    join public.profiles p on p.id = m.user_id
    where m.user_id = (select auth.uid())
      and m.organization_id = p_org
      and r.is_manager
      and m.status = 'active'
      and o.status = 'active'
      and p.status = 'active'
  );
$$;

-- The signed-in Main Admin has an open, unexpired inspection session for the organization.
create or replace function public.is_inspecting(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_inspection_sessions s
    join public.profiles p on p.id = s.admin_id
    where s.admin_id = (select auth.uid())
      and s.organization_id = p_org
      and s.ended_at is null
      and s.expires_at > now()
      and p.platform_role = 'main_admin'
      and p.status = 'active'
  );
$$;

-- Workspace read access: a member, or the Main Admin during an inspection.
create or replace function public.can_read_org(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_org_member(p_org) or public.is_inspecting(p_org);
$$;

-- Manager-level read access (for example a delivery organization's whole
-- shipment list, the driver register, the audit log).
create or replace function public.can_read_org_as_manager(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_org_manager(p_org) or public.is_inspecting(p_org);
$$;

-- Platform admin, or an active member of an active organization: may read the
-- shared catalogue and Component 1 intelligence. Pending, rejected and
-- suspended organizations' users may not.
create or replace function public.is_approved_user()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_platform_admin() or exists (
    select 1
    from public.organization_memberships m
    join public.organizations o on o.id = m.organization_id
    join public.profiles p on p.id = m.user_id
    where m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.status = 'active'
      and p.status = 'active'
  );
$$;

-- The signed-in manager manages an organization this user belongs to.
create or replace function public.manages_user(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.organization_memberships m
    where m.user_id = p_user and public.is_org_manager(m.organization_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- Pharmacies and warehouses
-- ---------------------------------------------------------------------------

create or replace function public.can_access_pharmacy(p_pharmacy_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.pharmacies ph
    where ph.id = p_pharmacy_id and public.can_read_org(ph.organization_id)
  );
$$;

create or replace function public.can_access_warehouse(p_warehouse_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.warehouses w
    where w.id = p_warehouse_id and public.can_read_org(w.organization_id)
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
      and m.status = 'active'
      and o.status = 'active'
      and p.status = 'active'
  );
$$;

-- Warehouse of a storage structure row (for racks, locations, stock, movements).
create or replace function public.zone_warehouse(p_zone_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select z.warehouse_id from public.warehouse_zones z where z.id = p_zone_id;
$$;

create or replace function public.rack_warehouse(p_rack_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select z.warehouse_id
  from public.warehouse_racks r
  join public.warehouse_zones z on z.id = r.zone_id
  where r.id = p_rack_id;
$$;

create or replace function public.location_warehouse(p_location_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select z.warehouse_id
  from public.storage_locations l
  join public.warehouse_racks r on r.id = l.rack_id
  join public.warehouse_zones z on z.id = r.zone_id
  where l.id = p_location_id;
$$;

-- ---------------------------------------------------------------------------
-- Orders, returns and shipments (records shared by more than one organization)
-- ---------------------------------------------------------------------------

-- The ordering pharmacy, or the warehouse the order is addressed to.
create or replace function public.can_access_order(p_order_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.purchase_orders o
    where o.id = p_order_id
      and (public.can_access_pharmacy(o.pharmacy_id) or public.can_access_warehouse(o.warehouse_id))
  );
$$;

-- The returning pharmacy, or the warehouse the return goes back to.
create or replace function public.can_access_return(p_return_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.return_requests r
    where r.id = p_return_id
      and (public.can_access_pharmacy(r.pharmacy_id) or public.can_access_warehouse(r.warehouse_id))
  );
$$;

create or replace function public.is_trip_driver(p_shipment_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.cold_chain_shipments c
    join public.cold_chain_drivers d on d.id = c.driver_id
    where c.shipment_id = p_shipment_id
      and d.profile_id = (select auth.uid())
      and public.is_org_member(d.organization_id)
  );
$$;

-- Goods side of a shipment (items, batches, prices): destination pharmacy and
-- source warehouse only. The carrier does not see the goods.
create or replace function public.can_access_shipment_goods(p_shipment_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.shipments s
    where s.id = p_shipment_id
      and (public.can_access_pharmacy(s.pharmacy_id) or public.can_access_warehouse(s.warehouse_id))
  );
$$;

-- A shipment and its monitoring data: destination pharmacy, source warehouse,
-- the carrier's managers, and the driver of the trip (delivery operators see
-- only their own trips).
create or replace function public.can_access_shipment(p_shipment_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.can_access_shipment_goods(p_shipment_id)
      or exists (
           select 1 from public.shipments s
           where s.id = p_shipment_id
             and public.can_read_org_as_manager(s.delivery_organization_id)
         )
      or public.is_trip_driver(p_shipment_id);
$$;

-- ---------------------------------------------------------------------------
-- Batches: QR records shared through explicit relationships
-- ---------------------------------------------------------------------------

-- A warehouse the user can read has held this batch.
create or replace function public.warehouse_handles_batch(p_batch_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.inventory_movements mv
    where mv.batch_id = p_batch_id
      and public.can_access_warehouse(public.location_warehouse(coalesce(mv.to_location_id, mv.from_location_id)))
  );
$$;

-- A pharmacy the user can read was sent this batch.
create or replace function public.pharmacy_received_batch(p_batch_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.shipment_items si
    where si.batch_id = p_batch_id and public.can_access_pharmacy(si.pharmacy_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- Counterparties: organizations linked to the caller's organization by a
-- supply relationship, an order or a shipment the caller can see.
-- ---------------------------------------------------------------------------

create or replace function public.is_counterparty_org(p_org uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    -- supplier relationship (pharmacies.warehouse_id)
    select 1
    from public.pharmacies ph
    join public.warehouses w on w.id = ph.warehouse_id
    where p_org in (ph.organization_id, w.organization_id)
      and (public.can_read_org(ph.organization_id) or public.can_read_org(w.organization_id))
  ) or exists (
    -- orders
    select 1
    from public.purchase_orders o
    join public.pharmacies ph on ph.id = o.pharmacy_id
    join public.warehouses w on w.id = o.warehouse_id
    where p_org in (ph.organization_id, w.organization_id)
      and (public.can_read_org(ph.organization_id) or public.can_read_org(w.organization_id))
  ) or exists (
    -- shipments, including the carrier
    select 1
    from public.shipments s
    join public.pharmacies ph on ph.id = s.pharmacy_id
    left join public.warehouses w on w.id = s.warehouse_id
    where (p_org = ph.organization_id or p_org = w.organization_id or p_org = s.delivery_organization_id)
      and public.can_access_shipment(s.id)
  );
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.current_platform_role()', 'public.is_main_admin()', 'public.is_super_admin()',
    'public.is_platform_admin()', 'public.is_admin()',
    'public.is_org_member(uuid)', 'public.belongs_to_org(uuid)', 'public.has_org_role(uuid, text[])',
    'public.is_org_manager(uuid)', 'public.is_inspecting(uuid)', 'public.can_read_org(uuid)',
    'public.can_read_org_as_manager(uuid)', 'public.is_approved_user()', 'public.manages_user(uuid)',
    'public.can_access_pharmacy(uuid)', 'public.can_access_warehouse(uuid)', 'public.is_warehouse_staff()',
    'public.zone_warehouse(uuid)', 'public.rack_warehouse(uuid)', 'public.location_warehouse(uuid)',
    'public.can_access_order(uuid)', 'public.can_access_return(uuid)', 'public.is_trip_driver(uuid)',
    'public.can_access_shipment_goods(uuid)', 'public.can_access_shipment(uuid)',
    'public.warehouse_handles_batch(uuid)', 'public.pharmacy_received_batch(uuid)',
    'public.is_counterparty_org(uuid)'
  ]
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
