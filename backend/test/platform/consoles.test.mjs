// The platform owner (Main Admin) console functions and what the owner may
// read (20261216000000_platform_consoles.sql, 20261218000000_simplified_roles.sql),
// in an in-memory PostgreSQL with every migration and the sample seeds.

import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "../support/pglite.mjs";

let db, one, asUser;
const U = {};

const signUp = async (email, metadata = {}) =>
  (await one("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, metadata])).id;

const register = (email, type) =>
  signUp(email, {
    full_name: "Contact Person",
    registration: { type, name: `${type} ${email}`, contact_person: "Contact Person", phone: "+94 77 123 4567", address: "Colombo" },
  });

const call = (userId, sql, params) => asUser(userId, () => one(sql, params));

before(async () => {
  ({ db, one, asUser } = await createDatabase());
  U.owner = await signUp("owner@test.local");
  await db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.owner]);
  U.manager = await register("ph.manager@test.local", "pharmacy");
  U.org = (await one("select organization_id from organization_memberships where user_id = $1", [U.manager])).organization_id;
  await call(U.owner, "select public.admin_set_organization_status($1, 'active')", [U.org]);
  U.staff = await signUp("ph.staff@test.local", { full_name: "Staff" });
  await call(U.manager, "select public.org_add_member('ph.staff@test.local', 'pharmacy_staff')");
  U.membership = (await one("select id from organization_memberships where user_id = $1", [U.staff])).id;
});

describe("one platform owner", () => {
  test("super_admin can no longer be assigned", async () => {
    await assert.rejects(db.query("update profiles set platform_role = 'super_admin' where id = $1", [U.owner]), /profiles_platform_role_check/);
    assert.equal((await call(U.owner, "select public.is_super_admin() s")).s, false);
  });

  test("the owner gets organization counts but no account or staff figures; organization members cannot", async () => {
    const { o } = await call(U.owner, "select public.platform_overview() o");
    assert.deepEqual([o.accounts, o.memberships], [undefined, undefined]);
    assert.ok(o.organizations.some((g) => g.type === "pharmacy" && g.status === "active" && g.count >= 1));
    await assert.rejects(call(U.manager, "select public.platform_overview()"), /Only a platform admin/);
  });

  test("the owner does not change members' roles; organization admins do", async () => {
    await assert.rejects(
      call(U.owner, "select public.admin_update_member($1, 'pharmacy_manager', 'active')", [U.membership]),
      /permission denied/
    );
    await call(U.manager, "select public.org_update_member($1, 'pharmacy_manager', 'active')", [U.membership]);
    assert.equal((await one("select role from organization_memberships where id = $1", [U.membership])).role, "pharmacy_manager");
  });

  test("the owner reads organizations, but no accounts or memberships, and no staff entries of the audit log", async () => {
    const r = await call(
      U.owner,
      `select (select count(*) from organizations)::int orgs, (select count(*) from organization_memberships)::int members,
              (select count(*) from profiles)::int profiles,
              (select count(*) from audit_logs where module = 'platform')::int platform_logs,
              (select count(*) from audit_logs where entity_type = 'organization_membership')::int staff_logs,
              (select count(*) from audit_logs where module <> 'platform')::int other_logs`
    );
    assert.ok(r.orgs >= 1 && r.platform_logs >= 1);
    assert.deepEqual([r.members, r.profiles, r.staff_logs], [0, 1, 0], "only their own account");
    assert.ok((await one("select count(*)::int c from audit_logs where entity_type = 'organization_membership'")).c > 0, "staff entries exist");
    assert.equal(r.other_logs, 0);
    assert.ok((await one("select count(*)::int c from audit_logs where module <> 'platform'")).c > 0, "seeded operational audit entries exist");
  });

  test("the owner reads no pharmacy or warehouse operational data", async () => {
    const r = await call(
      U.owner,
      `select (select count(*) from sales)::int sales, (select count(*) from pharmacy_inventory)::int inventory,
              (select count(*) from warehouse_stock)::int stock, (select count(*) from purchase_orders)::int orders,
              (select count(*) from shipments)::int shipments, (select count(*) from cold_chain_readings)::int readings`
    );
    assert.deepEqual(Object.values(r), [0, 0, 0, 0, 0, 0]);
  });
});

describe("inspection mode is removed", () => {
  test("nobody can start or end an inspection", async () => {
    await assert.rejects(call(U.owner, "select public.start_inspection($1, 'Checking stock')", [U.org]), /permission denied/);
    await assert.rejects(call(U.owner, "select public.end_inspection()"), /permission denied/);
  });

  test("even an open session row grants nothing", async () => {
    await db.query("insert into admin_inspection_sessions (admin_id, organization_id, reason) values ($1, $2, 'Left over')", [U.owner, U.org]);
    assert.equal((await call(U.owner, "select public.is_inspecting($1) i", [U.org])).i, false);
    assert.equal((await call(U.owner, "select count(*)::int c from sales")).c, 0);
  });
});
