# Multi-tenant platform: final report

Branch: `development`. Commits:

| Phase | Commit | Subject |
| --- | --- | --- |
| 2 | d8e84c7 | docs: multi-tenant phase 2 schema, backfill and RLS drafts |
| 3 | 86768cf | feat(db): multi-tenant organizations, memberships and tenant row level security |
| 4 | f301ee6 | feat: organization registration, approval status and tenant-scoped access |
| 5 | 8a392a6 | feat: role workspaces and Main Admin and Super Admin consoles |
| 6 | d6864d9 | feat: read-only Main Admin inspection sessions |

Detail documents: `phase-2-design.md`, `phase-4-registration.md`,
`phase-5-workspaces.md`, `phase-6-inspection.md` (this folder).

**Superseded in part by `simplified-roles.md`** (migration
`20261218000000_simplified_roles.sql`): there is now one platform owner (the
Super Admin is merged into the Main Admin), delivery is run by the warehouse
(drivers are warehouse members, no delivery organizations), and inspection
mode is removed. Sections below that describe the Super Admin, delivery
organizations or inspection describe the earlier design.

## 1. Schema and migrations, in order

All migrations are additive: no table, column or row was dropped or renamed.
All of them have been applied to the remote project. Phase 7 checked that the
functions exist and that the row counts are unchanged.

| Migration | What it does |
| --- | --- |
| `20261214000000_multi_tenant_tables.sql` | New tables `organizations`, `organization_roles` (6 roles), `organization_memberships`, `admin_inspection_sessions`, `platform_settings`; `profiles.platform_role` (only settable from the SQL editor, trigger-guarded); `audit_logs` gains `organization_id`, `actor_role`, `inspection_session_id`. |
| `20261214000001_multi_tenant_org_columns.sql` | Nullable `organization_id` on pharmacies, warehouses, the cold-chain fleet and devices; `delivery_organization_id` on shipments. |
| `20261214000002_multi_tenant_backfill.sql` | One organization per existing pharmacy and warehouse, one delivery organization for the existing fleet, memberships from the legacy `profiles.role`, carrier on existing shipments, audit organization. Re-runnable. |
| `20261214000003_multi_tenant_constraints.sql` | NOT NULL after the backfill, organization-type checks (a pharmacy row only in a pharmacy organization), locked organization type, indexes. |
| `20261214000004_multi_tenant_access_helpers.sql` | `security definer` helpers used by the policies: `is_main_admin`, `is_super_admin`, `is_org_member`, `is_org_manager`, `is_inspecting`, `can_read_org`, `is_approved_user`, `can_access_pharmacy`, `can_access_warehouse`, `can_access_shipment`, ... |
| `20261214000005_multi_tenant_rls.sql` | SELECT policies for every tenant and platform table (section 2). Legacy browser write policies removed; all writes stay server-side. |
| `20261214000006_multi_tenant_writers.sql` | Organization columns filled for rows written by the backend and background jobs. |
| `20261215000000_platform_access.sql` | Registration in `handle_new_user()` (organization, pharmacy or warehouse record, manager membership, one transaction), `user_access()` / `my_access()`, `org_add_member`, `org_update_member`, `admin_set_organization_status`, `admin_set_user_status`, `set_platform_setting`. |
| `20261216000000_platform_consoles.sql` | `admin_update_member`, `platform_overview` (counts only). |
| `20261217000000_inspection_sessions.sql` | `start_inspection`, `end_inspection` (and the internal `close_inspection`). |

## 2. Row level security, per table

Signed-in users only get SELECT. Every write goes through the backend
(service role) or a `security definer` function that checks the caller's role
in the database. The anonymous role is refused on every table; this was
checked live in Phase 7 (`42501 permission denied`).

"Own" means an active membership of an active organization, by an active
account. It also includes the Main Admin during an open, unexpired inspection
of that organization.

| Table(s) | Who can read |
| --- | --- |
| organizations | own members (any status, for the status page); platform admins; counterparties |
| organization_roles | any signed-in user |
| organization_memberships | own rows; the organization's managers; Main Admin |
| admin_inspection_sessions | Main Admin |
| platform_settings | platform admins |
| profiles | own row; Main Admin; managers of the user's organization |
| audit_logs | Main Admin; the organization's managers |
| C1 tables (articles, events, impacts, demand, forecasts), medicines, batches, product_barcodes | approved users (platform admin, or active member of an active organization) |
| pharmacies | own members; counterparties (supplying warehouse, carrier); Main Admin |
| pharmacy_inventory, sales, sale_items, stock_movements, reorder_settings, pharmacy forecasts, recommendations, pharmacy_alerts | own pharmacy |
| purchase_orders, purchase_order_items, shipment_discrepancies | ordering pharmacy; addressed warehouse |
| return_requests, return_items | returning pharmacy; receiving warehouse |
| shipments | pharmacy, warehouse, carrier managers, the trip's driver |
| shipment_items | pharmacy and warehouse (not the carrier) |
| warehouses | own members; counterparties |
| warehouse zones, racks, storage_locations, warehouse_stock, inventory_movements, fulfilments, picks, integration and scan events | own warehouse |
| batch_qr_codes | warehouses that held the batch; pharmacies it was shipped to |
| cold_chain_shipments, readings, alerts, risk_predictions, issues | same as shipments |
| cold_chain_drivers | carrier managers; the driver's own record |
| cold_chain_trucks | carrier members |
| cold_chain_devices | nobody (backend only) |

The Super Admin reads organizations and settings only, and gets platform totals
through `platform_overview()`. Accounts, memberships, the audit log and tenant
rows are closed to them.

## 3. Test results (Phase 7 run)

| Suite | Result |
| --- | --- |
| Backend, all (`npm test` in `backend`) | 383 / 383 pass |
| of which tenant isolation (`test/platform/isolation.test.mjs`, PGlite with every migration and seed) | 25 / 25 |
| registration and approval (`registration.test.mjs`) | 15 / 15 |
| consoles (`consoles.test.mjs`) | 7 / 7 |
| inspection sessions (`inspection.test.mjs`) | 8 / 8 |
| identity, read-only inspection view (`identity.test.js`) | 3 / 3 |
| AI service (`python -m unittest discover tests`) | 219 run, OK, 12 skipped |
| Frontend lint (`npm run lint`) | clean |
| Frontend build (`npm run build`) | passes |
| Typecheck | not applicable: the frontend and backend are JavaScript (no TypeScript configuration) |

Isolation tests cover these cases:
- cross-organization reads for each table group;
- pending and suspended organizations;
- accounts without an organization;
- carrier and driver access;
- writes to inventory, sales and analytics, and attempts to self-assign a role
  or platform role (even by the service role);
- the Main Admin with and without an inspection;
- the Super Admin;
- anonymous access.

## 4. Where each component lives

C1 Event intelligence and demand forecasting, C2 Cold chain, C3 Warehouse,
C4 Pharmacy (repository numbering). The full page map is in
`phase-5-workspaces.md`.

| Workspace | C1 | C2 | C3 | C4 |
| --- | --- | --- | --- | --- |
| Pharmacy | Intelligence pages, pharmacy demand forecasts | Incoming shipments (read) | | All pharmacy pages |
| Warehouse | Intelligence pages | Dispatch to monitoring, shipments | All warehouse pages | Orders, returns and discrepancies from pharmacies (warehouse side) |
| Delivery manager | Intelligence pages | Shipments, monitoring, allocation, drivers, trucks, sensors | | |
| Delivery operator | | Driver portal | | |
| Main Admin | Article refresh and AI runs | During inspection | During inspection | During inspection |
| Super Admin | Intelligence pages (read) | Totals only | Totals only | Totals only |

## 5. Not implemented

- Dynamic price prediction (pharmacy). Shown disabled in the sidebar.
- Pharmacy reports. Shown disabled in the sidebar.
- Invitation emails. A person signs up with "Create a staff account", then a
  manager adds them by email.
- Password reset. There is no reset page or flow in the application.
- Carrier selection when several delivery organizations exist.
- The shared product catalogue and the legacy pharmacy "Users and access" tab
  in the Main Admin console. Their backend routes are Main Admin only; the UI
  is hidden.

## 6. Dependencies added

| Package | Version | Where | Why |
| --- | --- | --- | --- |
| react-hook-form | 7.93.0 | frontend | Sign-up forms (approved at checkpoint 1) |
| @hookform/resolvers | 7.0.15 | frontend | zod validation for react-hook-form |
| zod | 4.6.7 | frontend | One schema per organization type, shared by the form and the server action |

The shadcn `field` component was added by hand (`components/ui/field.jsx`)
instead of through the CLI, which would have added an unapproved package. The
backend test database (PGlite) was already a dependency.

## 7. Known limitations

- An organization with several warehouses uses its first warehouse.
- Warehouse staff see the pharmacies they supply. This is derived from
  `pharmacies.warehouse_id` plus orders, shipments and returns.
- One membership per account in the UI. The table allows more.
- Inspection expiry is recorded in the audit log only when the Main Admin next
  starts or ends a session. Access stops at expiry regardless.
- During an inspection the Drivers and Trucks pages still show their forms.
  The backend refuses submission with a read-only message.
- `/api/event-intel` and `/api/ingestion` (Component 1) have no user sign-in
  check. This predates this work; ingestion has its own key.
- Legacy `profiles.role` values remain in the table for compatibility but
  grant nothing.

## 8. Manual tests still to run

These need real sign-ins, which automated checks cannot do. Use separate
browsers or private windows per account.

1. Register a pharmacy, a warehouse and a delivery organization. Each sees
   "Registration under review" and no workspace page. Typing
   `/dashboard/pharmacy` should redirect to the status page.
2. Main Admin: approve one, reject one with a reason. The rejected
   organization sees the reason on its status page.
3. Manager: create a staff account with "Create a staff account" and add it in
   Members. Then change its role and suspend it. The suspended account sees the
   status page.
4. Two pharmacies: each sees only its own inventory, sales and orders. Repeat
   for warehouse orders and for the delivery organization's shipments.
5. Main Admin inspection: start, check the banner and that a change is refused,
   end. Then check the audit log entries.
6. Super Admin: overview figures; turn approval off, register an organization
   (it starts active), turn approval back on.
7. Every component once: C1 intelligence pages, C2 shipment detail and driver
   portal, C3 receive and FEFO, C4 POS sale.
8. Sign in and sign out from the staff and driver login pages, in light and
   dark themes. Watch the browser console and the backend log for errors.

Already checked in Phase 7:
- the sign-up type choice and form validation (light and dark);
- signed-out redirects from the console, status and settings pages to
  `/login`;
- no browser console errors;
- anonymous access refused on the live database.

## 9. Promote your own accounts

Run in the Supabase SQL editor. Only the SQL editor can set `platform_role`;
nobody can sign up as an administrator. Use a different account for each role.

```sql
-- Main Admin
update public.profiles set platform_role = 'main_admin' where email = 'YOUR_MAIN_ADMIN_EMAIL';

-- Super Admin
update public.profiles set platform_role = 'super_admin' where email = 'YOUR_SUPER_ADMIN_EMAIL';

-- Check
select email, platform_role, status from public.profiles where platform_role is not null;
```

To remove a platform role later: `update public.profiles set platform_role = null where email = '...';`
