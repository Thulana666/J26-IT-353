# Multi-tenant platform: Phase 5 role workspaces and consoles

Migration: `supabase/migrations/20261216000000_platform_consoles.sql`
(`admin_update_member`, `platform_overview`).

Each account sees the workspace of its organization type, or its platform
console. The sidebar is built from `frontend/src/lib/navigation.js` (routes and
roles) and `frontend/src/components/app/nav-sections.js` (grouping). Hiding a
page is not the security boundary: row level security and the backend scope
every read and write to the caller's organization (Phases 3 and 4).

Component numbering in this repository: C1 Event intelligence and demand
forecasting, C2 Cold chain, C3 Warehouse, C4 Pharmacy.

## Pharmacy workspace (pharmacy_manager, pharmacy_staff)

| Requested | Where | Component |
| --- | --- | --- |
| Dashboard | `/dashboard`, `/dashboard/pharmacy` | C4 |
| Inventory, batches, expiry, stock | `/dashboard/pharmacy/inventory` (batch, expiry and stock per medicine; movement history on the medicine page) | C4 |
| Stock movements | Medicine page: `/dashboard/pharmacy/inventory/[medicineId]` | C4 |
| Receiving | `/dashboard/pharmacy/receiving` | C4 |
| Purchase | `/dashboard/pharmacy/orders` (orders to the warehouse, recommended Q*) | C4 |
| Sales | `/dashboard/pharmacy/pos` | C4 |
| Returns, discrepancies | `/dashboard/pharmacy/returns`, `/dashboard/pharmacy/discrepancies` | C4 |
| Demand forecasting | `/dashboard/pharmacy/analytics`, `/dashboard/pharmacy/research`, `/dashboard/medicine-impact/*` | C4, C1 |
| Alerts | `/dashboard/pharmacy/alerts` and the top-bar bell | C4 |
| Shipments to the pharmacy | `/dashboard/cold-chain` (read-only) | C2 |
| Settings | `/dashboard/pharmacy/settings` (profile and thresholds; managers edit) | C4 |
| Members | Account menu, `/dashboard/organization/members` (managers) | Platform |
| Dynamic price prediction | **Not implemented** (shown disabled in the sidebar) | |
| Reports | **Not implemented** (shown disabled in the sidebar) | |

## Warehouse workspace (warehouse_manager, warehouse_staff)

| Area | Where | Component |
| --- | --- | --- |
| Overview, inventory, batches | `/dashboard/warehouse`, `/dashboard/warehouse/inventory`, `/dashboard/warehouse/batches/[id]` | C3 |
| Receiving and allocation | `/dashboard/warehouse/allocation` | C3 |
| FEFO and expiry | `/dashboard/warehouse/fefo` | C3 |
| QR scan, storage, movements | `/dashboard/warehouse/qr`, `/dashboard/warehouse/storage`, `/dashboard/warehouse/movements` | C3 |
| Pharmacy orders, discrepancies, returns | `/dashboard/warehouse/orders`, `/dashboard/warehouse/discrepancies`, `/dashboard/warehouse/returns` | C3 |
| Dispatch to cold-chain monitoring | `/dashboard/cold-chain`, `/dashboard/cold-chain/start` | C2 |
| Configuration | `/dashboard/warehouse/settings` (managers edit) | C3 |
| Event intelligence | `/dashboard/medicine-impact/*` | C1 |
| Members | Account menu (managers) | Platform |

## Delivery workspace

| Role | Area | Where | Component |
| --- | --- | --- | --- |
| delivery_manager | Shipments carried by the organization, live monitoring, alerts, risk | `/dashboard/cold-chain`, `/dashboard/cold-chain/[shipmentId]`, `/dashboard/cold-chain/history` | C2 |
| delivery_manager | Trip allocation and start, issues | Shipment page | C2 |
| delivery_manager | Drivers, trucks, sensors | `/dashboard/cold-chain/drivers`, `/trucks`, `/devices` | C2 |
| delivery_manager | Members (drivers' accounts) | Account menu | Platform |
| delivery_operator | Assigned deliveries and status updates | Driver portal `/driver/dashboard`, `/driver/deliveries/[shipmentId]` | C2 |

## Main Admin console (platform_role main_admin)

| Area | Where |
| --- | --- |
| Registration review (approve; reject with a reason) and platform figures | `/dashboard/admin` |
| Organizations: status changes with a reason, members' roles and status, recent activity | `/dashboard/admin/organizations`, `/dashboard/admin/organizations/[id]` |
| Users: every account, its organization and role; activate, suspend or deactivate | `/dashboard/admin/users` |
| Audit log with module, organization and action filters | `/dashboard/admin/audit` |
| Event intelligence administration (article refresh, AI run) | `/dashboard/medicine-impact/articles`, `/dashboard/medicine-impact/news` |
| Inspection mode | Phase 6 |

The Main Admin has no organization workspace. `/dashboard` opens the console.

## Super Admin console (platform_role super_admin)

| Area | Where |
| --- | --- |
| Platform totals (counts only, from `platform_overview()`) | `/dashboard/platform` |
| Platform settings (registration approval, inspection session length) | `/dashboard/platform/settings` |

The Super Admin cannot read accounts, memberships, the audit log or any
organization's records (tested in `backend/test/platform/consoles.test.mjs`).

## Not changed

- The legacy warehouse Staff page (`/dashboard/warehouse/staff`) stays hidden;
  organization members replace it.
- The pharmacy settings "Users and access" and "Pharmacies and products" tabs
  are hidden. Their backend routes are Main Admin only and are not part of
  the Main Admin console. Ask before moving the shared product catalogue
  into the console.
