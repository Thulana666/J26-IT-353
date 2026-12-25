# Multi-tenant platform: Phase 4 registration, approval and access

Migration: `supabase/migrations/20261215000000_platform_access.sql`.

## Registration

The sign-up page (`/signup`) first asks for the organization type: Pharmacy,
Warehouse or Delivery organization. It has no administrator option. A second
option, "Create a staff account", creates an account that is not yet in any
organization.

Each type has its own form (`frontend/src/lib/registration.js`, zod schemas
shared by the form and the server action):

| Type | Fields |
| --- | --- |
| Pharmacy | name, licence number, contact person, phone, address, email, password |
| Warehouse | name, business registration number, contact person, phone, address, email, password |
| Delivery | organization or service name, contact person, phone, address, email, password |
| Staff account | full name, email, password |

The server action (`frontend/src/app/signup/actions.js`) validates the input
again and calls Supabase Auth `signUp` with the registration details in
`options.data.registration`. The database trigger `handle_new_user()` then
creates, in the same transaction as the `auth.users` row:

1. the profile,
2. the organization (status `pending` while the platform setting
   `registration_requires_approval` is true, otherwise `active`),
3. a `pharmacies` or `warehouses` record for that organization,
4. the manager membership (`pharmacy_manager`, `warehouse_manager` or
   `delivery_manager`),
5. an `organization.registered` audit entry.

If any step fails, Supabase Auth rolls the account back, so no half-created
records remain. `user_metadata` only carries the registration details; it never
grants a role. Platform roles are set only from the SQL editor (trigger guard
from Phase 3).

## Access summary

`user_access(user_id)` (service role only) and `my_access()` (the signed-in
user) return one summary:

```
{ userId, email, fullName, profileStatus, platformRole, state,
  membership: { id, role, roleLabel, status, isManager },
  organization: { id, name, type, status, statusReason, pharmacyId, warehouseId },
  inspection }
```

`state` is `active` or `platform` for accounts that may use the application.
Every other state (`pending`, `rejected`, `suspended`, `deactivated`,
`no_organization`, `inactive`, `membership_suspended`,
`membership_deactivated`) sees only the status page.

Enforcement:

- Database: the Phase 3 RLS policies only return tenant rows for active
  memberships of active organizations.
- Backend: `backend/src/platform/identity.js` loads `user_access` for every
  request. The warehouse, pharmacy and cold-chain routers refuse users whose
  state is not usable and scope every query to the caller's organization
  (warehouse id, pharmacy id or delivery organization id).
- Frontend: the proxy (`frontend/src/lib/supabase/proxy.js`) calls
  `my_access()` for `/dashboard` and the driver portal and redirects to
  `/account/status` unless the state is usable. `requireUser()` checks again
  in every page.

## Organization members

Managers open Members from the account menu
(`/dashboard/organization/members`). They add an existing staff account by
email with a role allowed for their organization type
(`org_add_member`), and change other members' role or status
(`org_update_member`). Both functions check in the database that the caller
manages the organization. A manager cannot change their own role or status.

Invitation emails are not implemented: the person signs up with
"Create a staff account" first, then the manager adds them.

## Administrator functions (used by the Phase 5 consoles)

- `admin_set_organization_status(org, status, reason)`: Main Admin only;
  approve, reject (pending only), suspend, deactivate or reactivate. A reason
  is required for every status except active. Audited.
- `admin_set_user_status(user, status, reason)`: Main Admin only; not for the
  caller's own account. Audited.
- `set_platform_setting(key, value)`: Super Admin only; validates
  `registration_requires_approval` (boolean) and `inspection_session_minutes`
  (5 to 480).

## Role mapping for existing pages

Existing pages still check a single role name. `legacyRole()` (backend
`identity.js`, frontend `lib/access.js`) derives it from the membership:

| Membership | Role seen by existing pages |
| --- | --- |
| pharmacy_manager, pharmacy_staff | pharmacy_staff |
| warehouse_manager, warehouse_staff | warehouse_staff |
| delivery_manager | delivery_manager |
| delivery_operator | driver |
| platform administrator | main_admin or super_admin |

Manager-only actions check `membership.isManager`: warehouse configuration,
batch status, label deactivation and stock corrections; pharmacy stock
corrections and profile; delivery fleet, devices, trip allocation and start.
The stored `profiles.role` no longer grants anything.

## Known limitations

- An organization with several warehouses uses its first warehouse.
- Warehouse staff see the pharmacies they supply (pharmacies linked to the
  warehouse, or with orders, shipments or returns for it).
- When several delivery organizations exist, unassigned shipments are not
  offered to any of them; carrier selection is not implemented.
- Password reset is not implemented.
