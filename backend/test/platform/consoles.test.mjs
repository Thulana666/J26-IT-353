// Main Admin and Super Admin console functions
// (supabase/migrations/20261216000000_platform_consoles.sql), in an in-memory
// PostgreSQL with every migration and the sample seeds.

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
const updateMember = (userId, membership, role, status, reason = null) =>
  call(userId, "select public.admin_update_member($1, $2, $3, $4)", [membership, role, status, reason]);

before(async () => {
  ({ db, one, asUser } = await createDatabase());
  U.mainAdmin = await signUp("main@test.local");
  U.superAdmin = await signUp("super@test.local");
  await db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.mainAdmin]);
  await db.query("update profiles set platform_role = 'super_admin' where id = $1", [U.superAdmin]);
  U.manager = await register("ph.manager@test.local", "pharmacy");
  U.org = (await one("select organization_id from organization_memberships where user_id = $1", [U.manager])).organization_id;
  await call(U.mainAdmin, "select public.admin_set_organization_status($1, 'active')", [U.org]);
  U.staff = await signUp("ph.staff@test.local", { full_name: "Staff" });
  await call(U.manager, "select public.org_add_member('ph.staff@test.local', 'pharmacy_staff')");
  U.membership = (await one("select id from organization_memberships where user_id = $1", [U.staff])).id;
});

describe("admin_update_member", () => {
  test("the Main Admin changes a member's role, with an audit entry", async () => {
    await updateMember(U.mainAdmin, U.membership, "pharmacy_manager", "active");
    const m = await one("select role, status from organization_memberships where id = $1", [U.membership]);
    assert.deepEqual([m.role, m.status], ["pharmacy_manager", "active"]);
    const log = await one(
      "select actor_role, organization_id, details from audit_logs where action = 'member.updated' and entity_id = $1 order by created_at desc limit 1",
      [U.membership]
    );
    assert.equal(log.actor_role, "main_admin");
    assert.equal(log.organization_id, U.org);
    assert.equal(log.details.from.role, "pharmacy_staff");
  });

  test("suspending needs a reason; a role of another organization type is refused", async () => {
    await assert.rejects(updateMember(U.mainAdmin, U.membership, null, "suspended"), /Give a reason/);
    await assert.rejects(updateMember(U.mainAdmin, U.membership, "warehouse_staff", "active"), /does not belong/);
    await updateMember(U.mainAdmin, U.membership, null, "suspended", "Left the pharmacy");
    assert.equal((await one("select status from organization_memberships where id = $1", [U.membership])).status, "suspended");
  });

  test("nobody else can call it", async () => {
    for (const user of [U.superAdmin, U.manager, U.staff]) {
      await assert.rejects(updateMember(user, U.membership, null, "active"), /Only the Main Admin/);
    }
    await db.exec("set role anon");
    try {
      await assert.rejects(db.query("select public.admin_update_member(null, null, 'active')"), /permission denied/);
    } finally {
      await db.exec("reset role");
    }
  });
});

describe("platform_overview", () => {
  test("platform administrators get counts", async () => {
    for (const admin of [U.superAdmin, U.mainAdmin]) {
      const { o } = await call(admin, "select public.platform_overview() o");
      assert.ok(o.accounts.total >= 4);
      assert.equal(o.accounts.platformAdmins, 2);
      assert.ok(o.organizations.some((g) => g.type === "pharmacy" && g.status === "active" && g.count >= 1));
      assert.ok(o.memberships.some((m) => m.role === "pharmacy_manager"));
      assert.equal(typeof o.activity.sales30Days, "number");
    }
  });

  test("organization members cannot see it", async () => {
    await assert.rejects(call(U.manager, "select public.platform_overview()"), /Only platform administrators/);
  });
});

describe("console reads under row level security", () => {
  test("the Main Admin reads organizations, members, profiles and the audit log", async () => {
    const r = await call(
      U.mainAdmin,
      `select (select count(*) from organizations)::int orgs, (select count(*) from organization_memberships)::int members,
              (select count(*) from profiles)::int profiles, (select count(*) from audit_logs)::int logs`
    );
    assert.ok(r.orgs >= 1 && r.members >= 2 && r.profiles >= 4 && r.logs >= 1);
  });

  test("the Super Admin reads organizations and settings but no accounts, members or audit log", async () => {
    const r = await call(
      U.superAdmin,
      `select (select count(*) from organizations)::int orgs, (select count(*) from platform_settings)::int settings,
              (select count(*) from organization_memberships)::int members, (select count(*) from profiles where id <> auth.uid())::int others,
              (select count(*) from audit_logs)::int logs`
    );
    assert.ok(r.orgs >= 1 && r.settings >= 2);
    assert.deepEqual([r.members, r.others, r.logs], [0, 0, 0]);
  });
});
