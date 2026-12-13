-- Multi-tenant platform, step 6 of 6: row level security policies.
-- DRAFT for review (Phase 2). Not applied.
--
-- Only SELECT policies are granted to signed-in users: every write still goes
-- through the backend (service role) or through security definer database
-- functions that check the caller's role in the database (Phases 4 and 6).
-- The existing "Admins can insert/update/delete" policies on Component 1 and
-- shared catalogue tables stay; is_admin() now means an active Main Admin.
--
-- anon (signed out) has no grant on any of these tables and gets nothing. The
-- ESP32 ingest function (cold_chain_ingest_readings) is unchanged.
--
-- Policies are dropped and recreated (no data is touched). Policy names kept
-- for reference: the old names are listed at each drop.

-- ---------------------------------------------------------------------------
-- New tables
-- ---------------------------------------------------------------------------

grant select on public.organizations, public.organization_roles, public.organization_memberships,
                public.admin_inspection_sessions, public.platform_settings to authenticated;

drop policy if exists "Members can read their organizations" on public.organizations;
create policy "Members can read their organizations" on public.organizations
  for select to authenticated using (public.belongs_to_org(id));

drop policy if exists "Platform admins can read organizations" on public.organizations;
create policy "Platform admins can read organizations" on public.organizations
  for select to authenticated using ((select public.is_platform_admin()));

drop policy if exists "Counterparties can read organizations" on public.organizations;
create policy "Counterparties can read organizations" on public.organizations
  for select to authenticated using (public.is_counterparty_org(id));

drop policy if exists "Signed-in users can read roles" on public.organization_roles;
create policy "Signed-in users can read roles" on public.organization_roles
  for select to authenticated using (true);

drop policy if exists "Users can read their memberships" on public.organization_memberships;
create policy "Users can read their memberships" on public.organization_memberships
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Managers can read their organization's memberships" on public.organization_memberships;
create policy "Managers can read their organization's memberships" on public.organization_memberships
  for select to authenticated using (public.can_read_org_as_manager(organization_id));

drop policy if exists "Main admins can read memberships" on public.organization_memberships;
create policy "Main admins can read memberships" on public.organization_memberships
  for select to authenticated using ((select public.is_main_admin()));

drop policy if exists "Main admins can read inspection sessions" on public.admin_inspection_sessions;
create policy "Main admins can read inspection sessions" on public.admin_inspection_sessions
  for select to authenticated using ((select public.is_main_admin()));

drop policy if exists "Platform admins can read settings" on public.platform_settings;
create policy "Platform admins can read settings" on public.platform_settings
  for select to authenticated using ((select public.is_platform_admin()));

-- ---------------------------------------------------------------------------
-- Profiles (existing "Users can view their own profile" stays)
-- ---------------------------------------------------------------------------

drop policy if exists "Main admins can read profiles" on public.profiles;
create policy "Main admins can read profiles" on public.profiles
  for select to authenticated using ((select public.is_main_admin()));

drop policy if exists "Managers can read their members' profiles" on public.profiles;
create policy "Managers can read their members' profiles" on public.profiles
  for select to authenticated using (public.manages_user(id));

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------

-- was: "Admins and pharmacy staff can read" (legacy admins and all pharmacy staff)
drop policy if exists "Admins and pharmacy staff can read" on public.audit_logs;
drop policy if exists "Main admins and managers can read" on public.audit_logs;
create policy "Main admins and managers can read" on public.audit_logs
  for select to authenticated
  using ((select public.is_main_admin()) or public.can_read_org_as_manager(organization_id));

-- ---------------------------------------------------------------------------
-- Component 1 intelligence and the shared catalogue: approved users only
-- ---------------------------------------------------------------------------

-- was: "Authenticated users can read" (any signed-in account, including
-- unassigned 'user' accounts)
do $$
declare
  t text;
begin
  foreach t in array array[
    'data_sources', 'locations', 'diseases', 'medicine_categories', 'events', 'event_articles',
    'event_locations', 'event_medicine_impacts', 'demand_records',
    'medicines', 'batches', 'product_barcodes'
  ]
  loop
    execute format('drop policy if exists "Authenticated users can read" on public.%I', t);
    execute format('drop policy if exists "Approved users can read" on public.%I', t);
    execute format(
      'create policy "Approved users can read" on public.%I
         for select to authenticated using ((select public.is_approved_user()))', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Pharmacies
-- ---------------------------------------------------------------------------

-- Pharmacy-only tables keep "Pharmacy staff can read their pharmacy"
-- (can_access_pharmacy(pharmacy_id), redefined in step 5):
--   pharmacy_inventory, sales, sale_items, stock_movements, reorder_settings,
--   pharmacy_forecast_runs, pharmacy_demand_forecasts, reorder_recommendations,
--   pharmacy_alerts

-- was: "Staff can read their pharmacies" (own pharmacy, or any warehouse staff)
drop policy if exists "Staff can read their pharmacies" on public.pharmacies;
drop policy if exists "Members, partners and main admins can read" on public.pharmacies;
create policy "Members, partners and main admins can read" on public.pharmacies
  for select to authenticated
  using (
    public.can_access_pharmacy(id)
    or public.is_counterparty_org(organization_id)
    or (select public.is_main_admin())
  );

-- ---------------------------------------------------------------------------
-- Orders, returns, shipments (shared between organizations)
-- ---------------------------------------------------------------------------

-- was, on all seven: "Pharmacy and warehouse staff can read"
-- (own pharmacy, or ANY warehouse staff for every pharmacy)
do $$
declare
  t text;
begin
  foreach t in array array['purchase_orders', 'purchase_order_items', 'shipments', 'shipment_items',
                           'shipment_discrepancies', 'return_requests', 'return_items']
  loop
    execute format('drop policy if exists "Pharmacy and warehouse staff can read" on public.%I', t);
    execute format('drop policy if exists "Parties can read" on public.%I', t);
  end loop;
end;
$$;

create policy "Parties can read" on public.purchase_orders
  for select to authenticated using (public.can_access_order(id));
create policy "Parties can read" on public.purchase_order_items
  for select to authenticated using (public.can_access_order(order_id));
create policy "Parties can read" on public.shipment_discrepancies
  for select to authenticated using (public.can_access_order(order_id));
create policy "Parties can read" on public.return_requests
  for select to authenticated using (public.can_access_return(id));
create policy "Parties can read" on public.return_items
  for select to authenticated using (public.can_access_return(return_id));
-- Header: pharmacy, warehouse, carrier managers, trip driver.
create policy "Parties can read" on public.shipments
  for select to authenticated using (public.can_access_shipment(id));
-- Goods: pharmacy and warehouse only (no inventory data for the carrier).
create policy "Parties can read" on public.shipment_items
  for select to authenticated using (public.can_access_shipment_goods(shipment_id));

-- ---------------------------------------------------------------------------
-- Warehouses (Component 3)
-- ---------------------------------------------------------------------------

-- Structure and stock: master data writes move to the backend only.
-- was: "Admins can insert/update/delete" (legacy admins could write any warehouse)
do $$
declare
  t text;
begin
  foreach t in array array['warehouses', 'warehouse_zones', 'warehouse_racks', 'storage_locations', 'batch_qr_codes']
  loop
    execute format('drop policy if exists "Admins can insert" on public.%I', t);
    execute format('drop policy if exists "Admins can update" on public.%I', t);
    execute format('drop policy if exists "Admins can delete" on public.%I', t);
    execute format('revoke insert, update, delete on public.%I from authenticated', t);
  end loop;

  -- was: "Authenticated users can read" (warehouses) and
  --      "Warehouse staff can read" (everything else, any warehouse)
  foreach t in array array['warehouses', 'warehouse_zones', 'warehouse_racks', 'storage_locations',
                           'warehouse_stock', 'batch_qr_codes', 'inventory_movements',
                           'warehouse_order_fulfilments', 'warehouse_order_picks',
                           'warehouse_integration_events', 'warehouse_scan_events']
  loop
    execute format('drop policy if exists "Authenticated users can read" on public.%I', t);
    execute format('drop policy if exists "Warehouse staff can read" on public.%I', t);
    execute format('drop policy if exists "Warehouse members can read" on public.%I', t);
  end loop;
end;
$$;

create policy "Warehouse members can read" on public.warehouses
  for select to authenticated
  using (
    public.can_access_warehouse(id)
    or public.is_counterparty_org(organization_id)
    or (select public.is_main_admin())
  );
create policy "Warehouse members can read" on public.warehouse_zones
  for select to authenticated using (public.can_access_warehouse(warehouse_id));
create policy "Warehouse members can read" on public.warehouse_racks
  for select to authenticated using (public.can_access_warehouse(public.zone_warehouse(zone_id)));
create policy "Warehouse members can read" on public.storage_locations
  for select to authenticated using (public.can_access_warehouse(public.rack_warehouse(rack_id)));
create policy "Warehouse members can read" on public.warehouse_stock
  for select to authenticated using (public.can_access_warehouse(public.location_warehouse(storage_location_id)));
create policy "Warehouse members can read" on public.inventory_movements
  for select to authenticated
  using (public.can_access_warehouse(public.location_warehouse(coalesce(from_location_id, to_location_id))));
create policy "Warehouse members can read" on public.warehouse_order_fulfilments
  for select to authenticated using (public.can_access_warehouse(warehouse_id));
-- Rack allocation of picks: warehouse only, never the pharmacy.
create policy "Warehouse members can read" on public.warehouse_order_picks
  for select to authenticated
  using (exists (select 1 from public.warehouse_order_fulfilments f where f.id = fulfilment_id));
create policy "Warehouse members can read" on public.warehouse_integration_events
  for select to authenticated
  using (exists (select 1 from public.shipments s
                 where s.id = entity_id and public.can_access_warehouse(s.warehouse_id)));
create policy "Warehouse members can read" on public.warehouse_scan_events
  for select to authenticated using (public.can_access_warehouse(warehouse_id));

-- QR records: the warehouse that holds or held the batch, and the pharmacies
-- the batch was shipped to.
create policy "Warehouse members can read" on public.batch_qr_codes
  for select to authenticated
  using (public.warehouse_handles_batch(batch_id) or public.pharmacy_received_batch(batch_id));

-- ---------------------------------------------------------------------------
-- Cold chain (Component 2)
-- ---------------------------------------------------------------------------

-- was: "Pharmacy and warehouse staff can read" + "Drivers can read their trips"
do $$
declare
  t text;
begin
  foreach t in array array['cold_chain_shipments', 'cold_chain_readings', 'cold_chain_alerts',
                           'cold_chain_risk_predictions', 'cold_chain_issues']
  loop
    execute format('drop policy if exists "Pharmacy and warehouse staff can read" on public.%I', t);
    execute format('drop policy if exists "Drivers can read their trips" on public.%I', t);
    execute format('drop policy if exists "Shipment parties can read" on public.%I', t);
    execute format(
      'create policy "Shipment parties can read" on public.%I
         for select to authenticated using (public.can_access_shipment(shipment_id))', t);
  end loop;
end;
$$;

-- Drivers hold personal data: the delivery organization's managers, and each
-- driver's own record. was: "Warehouse staff can read" + "Drivers can read their own record"
drop policy if exists "Warehouse staff can read" on public.cold_chain_drivers;
drop policy if exists "Drivers can read their own record" on public.cold_chain_drivers;
drop policy if exists "Delivery managers can read" on public.cold_chain_drivers;
create policy "Delivery managers can read" on public.cold_chain_drivers
  for select to authenticated using (public.can_read_org_as_manager(organization_id));
create policy "Drivers can read their own record" on public.cold_chain_drivers
  for select to authenticated
  using (profile_id = (select auth.uid()) and public.is_org_member(organization_id));

-- Trucks: every member of the delivery organization.
-- was: "Warehouse staff can read"
drop policy if exists "Warehouse staff can read" on public.cold_chain_trucks;
drop policy if exists "Delivery members can read" on public.cold_chain_trucks;
create policy "Delivery members can read" on public.cold_chain_trucks
  for select to authenticated using (public.can_read_org(organization_id));

-- cold_chain_devices: unchanged, no policy (key hashes; backend only).
