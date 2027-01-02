# Multi-tenant platform: Phase 2 data model (draft)

Status: approved in Phase 2. The SQL files are in `supabase/migrations/`
(moved there in Phase 3), in this order:

| # | File | What it does |
|---|------|--------------|
| 1 | `20261214000000_multi_tenant_tables.sql` | New tables, `profiles.platform_role`, status `suspended`, platform-role guard, `audit_logs` columns. RLS on, no policies. |
| 2 | `20261214000001_multi_tenant_org_columns.sql` | Nullable organization columns on existing tables. |
| 3 | `20261214000002_multi_tenant_backfill.sql` | Organizations, fleet owner, carrier, memberships, audit and scan backfill. Re-runnable. |
| 4 | `20261214000003_multi_tenant_constraints.sql` | NOT NULL, organization-type triggers, type lock, audit trigger, indexes. |
| 5 | `20261214000004_multi_tenant_access_helpers.sql` | Security definer helpers; redefines 4 existing helpers in place. |
| 6 | `20261214000005_multi_tenant_rls.sql` | Policy replacement. Apply together with step 5. |
| 7 | `20261214000006_multi_tenant_writers.sql` | Added in Phase 3: organization columns filled for backend and background writers; fleet must belong to the carrier. |

## Design decisions

- **Organization type vs role.** `organizations.type` (pharmacy, warehouse,
  delivery) decides whose data a user reaches. `organization_memberships.role`
  decides what they may do. A trigger keeps the role inside the type.
- **Roles: catalogue table + permission map in code.** `organization_roles`
  (role, organization_type, is_manager, label). Adding a role is one insert;
  RLS reads only `is_manager`. What each role may do in the app is a permission
  map in the backend/frontend. A `role_permissions` table was not chosen: no
  policy needs per-permission rows, and an editable permission matrix adds an
  admin UI the project does not need.
- **Platform roles** are `profiles.platform_role` (`super_admin`, `main_admin`,
  null). Never in user_metadata. A trigger refuses any change unless the session
  is the database owner (SQL editor): not the browser, not the backend's
  service role.
- **Tenant keys reuse what exists.** `pharmacies` and `warehouses` get
  `organization_id`; every pharmacy table already has `pharmacy_id`, every
  warehouse table reaches `warehouse_id` through zone/rack/location. No
  redundant `organization_id` on 30 tables, so no copies that can drift.
- **Shipments** keep `warehouse_id` (source) and `pharmacy_id` (destination)
  and gain `delivery_organization_id` (carrier). The driver is the trip's
  `cold_chain_drivers.profile_id`.
- **Shared, not owned:** `medicines`, `batches`, `product_barcodes`,
  `medicine_categories` and Component 1 intelligence. Readable by approved
  users only. Batches stay global because one batch moves from a warehouse to
  pharmacies.
- **Existing `audit_logs` is extended, not duplicated.** `entity_type/entity_id`
  are the target columns.
- **Two small extra tables:** `platform_settings` (approval switch, inspection
  length) and `organization_roles`.

## Table summary

New: `organizations`, `organization_roles`, `organization_memberships`,
`admin_inspection_sessions`, `platform_settings`.

Changed (columns added, nothing removed):

| Table | New column | Null after backfill |
|---|---|---|
| profiles | platform_role | yes (normal users) |
| pharmacies | organization_id | no |
| warehouses | organization_id | no |
| shipments | delivery_organization_id | yes (not yet handed to a carrier) |
| cold_chain_drivers / trucks / devices | organization_id | no |
| warehouse_scan_events | warehouse_id | yes (legacy unmatched scans) |
| audit_logs | organization_id, actor_role, inspection_session_id | yes |

Changed constraints: `profiles.status` adds `suspended`.

## Backfill plan

| Existing data | Becomes |
|---|---|
| Each pharmacy (SAMPLE-PH-COL, SAMPLE-PH-KDY) | Its own active pharmacy organization |
| Each warehouse (SAMPLE-CMB) | Its own active warehouse organization |
| Drivers, trucks, devices | Owned by new active org "PharmaTwin Research Delivery" |
| Shipments with cold-chain monitoring | Carried by that delivery organization |
| `pharmacy_staff` account | `pharmacy_staff` of its pharmacy's organization |
| `warehouse_staff` account | `warehouse_staff` of its warehouse (the only warehouse if unassigned) |
| `driver` account linked to a driver record | `delivery_operator` of the delivery organization |
| `admin` accounts | Nothing. Promote with the final SQL snippet. |
| `user` accounts | Nothing. They see the "no organization" status page. |
| audit_logs with pharmacy_id | organization_id filled |

No manager memberships are invented. Legacy `profiles.role`, `pharmacy_id` and
`warehouse_id` stay as they are; the backend reads them until Phase 3.

## RLS policy list (SELECT only; all writes stay server-side)

| Table(s) | Who can read |
|---|---|
| organizations | own members (any status, for the status page); platform admins; counterparties |
| organization_roles | any signed-in user |
| organization_memberships | own rows; the organization's managers; Main Admin |
| admin_inspection_sessions | Main Admin |
| platform_settings | platform admins |
| profiles | own row; Main Admin; managers of the user's organization |
| audit_logs | Main Admin; the organization's managers |
| C1 tables, medicines, batches, product_barcodes | approved users (platform admin, or active member of an active organization) |
| pharmacies | own members; counterparties (supplier warehouse, carrier); Main Admin |
| pharmacy_inventory, sales, sale_items, stock_movements, reorder_settings, forecasts, recommendations, pharmacy_alerts | own pharmacy (policy kept, helper redefined) |
| purchase_orders, purchase_order_items, shipment_discrepancies | ordering pharmacy; addressed warehouse |
| return_requests, return_items | returning pharmacy; receiving warehouse |
| shipments | pharmacy, warehouse, carrier managers, trip driver |
| shipment_items | pharmacy and warehouse only (not the carrier) |
| warehouses | own members; counterparties; Main Admin |
| zones, racks, storage_locations, warehouse_stock, inventory_movements, fulfilments, picks, integration and scan events | own warehouse only |
| batch_qr_codes | warehouses that held the batch; pharmacies it was shipped to |
| cold_chain_shipments, readings, alerts, risk_predictions, issues | same as shipments |
| cold_chain_drivers | carrier managers; the driver's own record |
| cold_chain_trucks | carrier members |
| cold_chain_devices | nobody (backend only, unchanged) |

"Own" always includes the Main Admin during an active inspection session of
that organization, and excludes pending, suspended, rejected and deactivated
organizations, suspended memberships and inactive accounts.

Writes dropped from browser roles: the legacy-admin write policies on
`warehouses`, `warehouse_zones`, `warehouse_racks`, `storage_locations` and
`batch_qr_codes` (the app never used them; the backend writes).

## Dry run

All six drafts were applied in an in-memory PGlite database after every
existing migration and the three sample seeds, with the live database's
account mix. 39 checks passed: backfill result, re-run is a no-op,
`updated_at` preserved, pharmacy A/B isolation, no rack or stock access for
pharmacies, warehouse sees only addressed orders, drivers see only their trip
and no goods, unassigned and unpromoted accounts see nothing, Main Admin needs
an inspection session, Super Admin sees organizations only, users cannot
change roles, memberships or organization status, the service role cannot set
`platform_role`, anon gets nothing.

## Known effects for Phase 3

- Existing `backend/test/*/database.test.mjs` RLS tests use legacy roles and
  will need memberships once these migrations are in the folder.
- Backend routes that create pharmacies, warehouses, drivers, trucks or devices
  must set `organization_id`. Backend middleware moves from `profiles.role` to
  memberships and adds warehouse and delivery scoping.
- Trip allocation must check that driver and truck belong to the shipment's
  carrier (function change in Phase 3).
- Not drafted yet: signup trigger (Phase 4), admin and manager RPCs (Phases 4
  and 5), inspection start/end RPCs (Phase 6).
