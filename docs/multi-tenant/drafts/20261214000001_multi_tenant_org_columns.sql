-- Multi-tenant platform, step 2 of 6: nullable organization columns.
-- DRAFT for review (Phase 2). Not applied.
--
-- Additive and nullable only; values are filled in step 3 and constraints
-- added in step 4.
--
--   pharmacies.organization_id             the pharmacy organization that runs it
--   warehouses.organization_id             the warehouse organization that runs it
--   shipments.delivery_organization_id     the delivery organization carrying it
--                                          (source = shipments.warehouse_id,
--                                           destination = shipments.pharmacy_id,
--                                           both unchanged)
--   cold_chain_drivers.organization_id     delivery organization that employs the driver
--   cold_chain_trucks.organization_id      delivery organization that owns the truck
--   cold_chain_devices.organization_id     delivery organization that owns the logger
--   warehouse_scan_events.warehouse_id     scans that matched no location (invalid
--                                          codes) cannot be traced to a warehouse
--                                          through their other columns
--
-- Every other organization-owned table reaches its tenant through a key it
-- already has:
--   pharmacy_id      pharmacy_inventory, sales, sale_items, stock_movements,
--                    reorder_settings, pharmacy_forecast_runs, pharmacy_demand_forecasts,
--                    reorder_recommendations, pharmacy_alerts, purchase_orders(+items),
--                    shipments(+items), shipment_discrepancies, return_requests(+items),
--                    cold_chain_* (copied from the shipment)
--   warehouse_id     warehouse_zones, warehouse_order_fulfilments, purchase_orders,
--                    return_requests, shipments
--   zone/rack/location chain  warehouse_racks, storage_locations, warehouse_stock,
--                    inventory_movements, warehouse_order_picks
-- Shared catalogue rows (medicines, batches, product_barcodes, medicine_categories)
-- and Component 1 intelligence (events, articles, ...) belong to no organization.

alter table public.pharmacies
  add column if not exists organization_id uuid references public.organizations (id) on delete restrict;

alter table public.warehouses
  add column if not exists organization_id uuid references public.organizations (id) on delete restrict;

alter table public.shipments
  add column if not exists delivery_organization_id uuid references public.organizations (id) on delete restrict;

alter table public.cold_chain_drivers
  add column if not exists organization_id uuid references public.organizations (id) on delete restrict;

alter table public.cold_chain_trucks
  add column if not exists organization_id uuid references public.organizations (id) on delete restrict;

alter table public.cold_chain_devices
  add column if not exists organization_id uuid references public.organizations (id) on delete restrict;

alter table public.warehouse_scan_events
  add column if not exists warehouse_id uuid references public.warehouses (id) on delete set null;
