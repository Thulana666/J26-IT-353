# Role model

Migration: `supabase/migrations/20270102000000_role_model_cleanup.sql`
(2027-01-02).

## The six roles

| Role | Stored as | What they do |
| --- | --- | --- |
| Platform admin | `profiles.platform_role = 'main_admin'` | Approves, rejects, suspends and deactivates pharmacies and warehouses. Sees organization details, not staff. |
| Pharmacy admin | membership `pharmacy_manager` | Runs the pharmacy and manages its staff. |
| Pharmacy staff | membership `pharmacy_staff` | Pharmacy workspace. |
| Warehouse admin | membership `warehouse_manager` | Runs the warehouse and its deliveries, and manages its staff and drivers. |
| Warehouse staff | membership `warehouse_staff` | Warehouse workspace. |
| Warehouse driver | membership `delivery_operator` | Driver Portal only. |

Whoever registers an organization is its admin. "Membership" is the row in
`organization_memberships`; it is the only source of a person's role in an
organization. The stored keys were kept: code that did not know a renamed
driver key would treat a driver as warehouse staff. The labels are in
`organization_roles.label` and `frontend/src/lib/access.js` (`ROLE_LABELS`).

## profiles.role is a summary

`profiles.role`, `pharmacy_id` and `warehouse_id` are kept by database
triggers from the membership and `platform_role`. Values: `platform_admin`,
`pharmacy_admin`, `pharmacy_staff`, `warehouse_admin`, `warehouse_staff`,
`warehouse_driver`, and `user` (no organization). Setting them by hand is
refused, and check constraints forbid combinations such as a pharmacy role with
a warehouse. Access is never decided from these columns.

| Old value | New value |
| --- | --- |
| anything | the value that matches the person's membership |
| anything, no membership | `user`, no pharmacy, no warehouse |

## Staff management

Staff page (`/dashboard/organization/members`), for pharmacy and warehouse
admins: add by email (the person signs up with "Create a staff account" first),
change role, suspend, reactivate, remove, add again. It calls `org_add_member`,
`org_update_member` and `org_remove_member`, which check in the database that
the caller is an admin of that organization.

Refused by the database:

- staff, drivers and the platform admin managing anyone;
- an admin touching another organization, or giving a role of the other
  organization type or the platform role;
- changing your own role or status;
- removing, suspending or demoting the last active admin of an organization in
  use, also when two admins do it at the same moment;
- one account in two organizations;
- making someone who works in an organization a platform admin.

## What the platform admin no longer sees

Accounts, memberships, staff counts and staff changes in the audit log. Row
level security enforces it; the Users page and the member lists are gone. An
account is blocked by its organization's admin; the platform admin can suspend
the organization.

## Organizations without an admin

Nobody can manage their staff until an admin is chosen. List them in the SQL
editor:

```sql
select o.id, o.name, o.type,
       (select string_agg(p.email || ' (' || m.role || ')', ', ')
        from organization_memberships m join profiles p on p.id = m.user_id
        where m.organization_id = o.id and m.status = 'active') as people
from organizations o
where o.status = 'active' and not exists (
  select 1 from organization_memberships m
  where m.organization_id = o.id and m.status = 'active'
    and m.role in ('pharmacy_manager', 'warehouse_manager'));
```

Then make one person the admin (replace both values; the person must have an
account and no other organization):

```sql
insert into organization_memberships (user_id, organization_id, role)
select p.id, o.id, o.type || '_manager'
from profiles p, organizations o
where lower(p.email) = lower('PERSON@EXAMPLE.COM') and o.id = 'ORGANIZATION-ID'
on conflict (user_id, organization_id) do update set role = excluded.role, status = 'active';
```

## Applying it

Deploy or restart the new frontend and backend first, then run the migration
file once in the Supabase SQL editor. The old registrations page reads account
counts that the migration removes. The migration deletes nothing and can run
twice.

Tests: `backend/test/platform/roles.test.mjs`, and the two-admins race in
`backend/test/warehouse/concurrency.test.mjs`.
