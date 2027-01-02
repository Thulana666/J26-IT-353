# Simplified roles

Replaces parts of Phases 4 to 6 after review with the project owner
(2026-12-13). Migration: `supabase/migrations/20261218000000_simplified_roles.sql`.

> Current roles and names: [role-model.md](role-model.md). Since 2027-01-02 the
> platform admin no longer sees or changes accounts, and Members is called Staff.

## Roles now

| Who | Role | What they do |
| --- | --- | --- |
| Platform owner | `profiles.platform_role = 'main_admin'` | Approves, rejects and suspends pharmacies and warehouses; lists accounts and can suspend or reactivate them; sees platform totals (organizations, accounts, members by role); changes platform settings. Reads no pharmacy or warehouse records, and only platform entries of the audit log. |
| Pharmacy admin | `pharmacy_manager` | Runs the pharmacy and manages its members (Members page). |
| Pharmacy staff | `pharmacy_staff` | Pharmacy workspace. |
| Warehouse admin | `warehouse_manager` | Runs the warehouse, manages its members, and runs deliveries: drivers, trucks, sensor devices, trip allocation and start. |
| Warehouse staff | `warehouse_staff` | Warehouse workspace; starts cold-chain monitoring at dispatch. |
| Driver | `delivery_operator`, label "Driver", a member of a warehouse | Driver Portal only: their own trips. Reads none of the warehouse's stock, storage or orders. |

How a driver is added: the person signs up with "Create a staff account", the
warehouse admin adds them on Members with the role Driver, then links the
account to a driver record on Cold Chain > Drivers.

## What changed

- **One platform owner.** The Super Admin role is merged into the Main Admin:
  existing Super Admins become Main Admins, and `super_admin` can no longer be
  set (`profiles_platform_role_check`). Platform totals and settings moved to
  the owner's console.
- **Organization admins manage their own people.** The owner no longer changes
  members' roles (`admin_update_member` is no longer callable). The owner can
  still suspend a whole account (`admin_set_user_status`) or organization.
- **Delivery is run by the warehouse.** No new delivery organizations can
  register. The fleet triggers and the carrier check now expect a warehouse
  organization; the carrier of a shipment is its own warehouse.
- **Existing delivery organizations are merged, not deleted.** For each one:
  the warehouse whose shipments it carried most (else the oldest active
  warehouse) takes its drivers, trucks and devices; driver accounts become
  that warehouse's Drivers; delivery managers become its warehouse staff (the
  warehouse admin can promote them). A person already in that warehouse keeps
  that membership and the old one is marked removed. The delivery organization
  is marked deactivated with a reason, and the merge is audited
  (`organization.merged`).
- **Inspection mode is removed.** `is_inspecting()` always answers false,
  `start_inspection` and `end_inspection` are no longer callable, and open
  sessions are closed. The sessions table and its history are kept.

Nothing is dropped. Tables, columns and old rows stay.

## Removing staff

Migration `20261220000000_remove_member.sql` adds `org_remove_member(membership)`.
A pharmacy or warehouse manager removes a member of their own organization from
Organization > Members (Remove, with a confirmation). The membership is kept
with status `deactivated`, so history and the `member.removed` audit entry stay,
and every access check (which needs an active membership) shuts the person out
at once. Removing a driver also unlinks their account from the warehouse's
driver records. Managers cannot remove themselves.

`org_add_member` now accepts a removed person: the same organization reactivates
the old membership with the chosen role (`member.readded`), and another
organization can add them as new. Removed members are listed apart on the page.

## Tests

- `backend/test/platform/simplified-roles.test.mjs` runs the migration on a
  database shaped like the live one (delivery organization with a manager, two
  drivers, fleet and a monitored shipment, a Super Admin, an open inspection
  session). It checks that nothing is deleted and that everything moves as
  described.
- `isolation.test.mjs`: drivers see only their own trips and no inventory; a
  second warehouse sees none of the first one's shipments or fleet; the owner
  reads no workspace data, and an inspection session row grants nothing.
- `registration.test.mjs`, `consoles.test.mjs`: delivery registration is
  refused; a warehouse admin adds a Driver; only the owner changes settings;
  the owner cannot change members' roles.

## Applying it

Run the migration file once in the Supabase SQL editor. On the live data it
moves "PharmaTwin Research Delivery" (2 drivers, its trucks and devices) into
the active warehouse, sets the carrier of every shipment to its warehouse, and
closes any open inspection session. The existing Main Admin is unchanged.
