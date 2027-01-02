// The six roles (20270102000000_role_model_cleanup.sql): what each may do and
// what is refused, the states that must not happen, and the backfill of
// accounts that existed before the migration.

import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "../support/pglite.mjs";

const MIGRATION = "20270102000000_role_model_cleanup.sql";

function helpers({ one, asUser }) {
  const signUp = async (email, metadata = {}) =>
    (await one("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, metadata])).id;
  return {
    signUp,
    register: (email, type) =>
      signUp(email, {
        full_name: `Contact ${email}`,
        registration: { type, name: `${type} ${email}`, contact_person: "Contact Person", phone: "+94 77 123 4567", address: "Colombo" },
      }),
    call: (userId, sql, params) => asUser(userId, () => one(sql, params)),
    add: (adminId, email, role) => asUser(adminId, async () => (await one("select public.org_add_member($1, $2) id", [email, role])).id),
    update: (adminId, membership, role, status = "active") =>
      asUser(adminId, () => one("select public.org_update_member($1, $2, $3)", [membership, role, status])),
    remove: (adminId, membership) => asUser(adminId, () => one("select public.org_remove_member($1)", [membership])),
    orgOf: async (userId) => (await one("select organization_id id from organization_memberships where user_id = $1", [userId])).id,
    membershipOf: async (userId) => (await one("select id from organization_memberships where user_id = $1", [userId])).id,
    profile: (userId) => one("select role, pharmacy_id, warehouse_id from profiles where id = $1", [userId]),
  };
}

describe("roles", () => {
  let db, one, all, asUser, asRole, h;
  const U = {};
  const M = {};

  before(async () => {
    const database = await createDatabase({ seeds: [] });
    ({ db, one, all, asUser, asRole } = database);
    h = helpers(database);
    U.platform = await h.signUp("platform@test.local");
    await db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.platform]);
    for (const [key, type] of [["pharmacyAdmin", "pharmacy"], ["warehouseAdmin", "warehouse"], ["otherAdmin", "pharmacy"]]) {
      U[key] = await h.register(`${key.toLowerCase()}@test.local`, type);
      await h.call(U.platform, "select public.admin_set_organization_status($1, 'active')", [await h.orgOf(U[key])]);
      M[key] = await h.membershipOf(U[key]);
    }
    for (const [key, admin, role] of [
      ["pharmacyStaff", "pharmacyAdmin", "pharmacy_staff"],
      ["warehouseStaff", "warehouseAdmin", "warehouse_staff"],
      ["driver", "warehouseAdmin", "delivery_operator"],
      ["otherStaff", "otherAdmin", "pharmacy_staff"],
    ]) {
      const email = `${key.toLowerCase()}@test.local`;
      U[key] = await h.signUp(email);
      M[key] = await h.add(U[admin], email, role);
    }
    U.nobody = await h.signUp("nobody@test.local");
  });

  test("each account is stored and labelled with its role", async () => {
    const expected = {
      platform: ["platform_admin", null],
      pharmacyAdmin: ["pharmacy_admin", "Pharmacy admin"],
      pharmacyStaff: ["pharmacy_staff", "Pharmacy staff"],
      warehouseAdmin: ["warehouse_admin", "Warehouse admin"],
      warehouseStaff: ["warehouse_staff", "Warehouse staff"],
      driver: ["warehouse_driver", "Warehouse driver"],
      nobody: ["user", null],
    };
    for (const [key, [role, label]] of Object.entries(expected)) {
      const p = await h.profile(U[key]);
      assert.equal(p.role, role, key);
      assert.equal(Boolean(p.pharmacy_id), role.startsWith("pharmacy"), `${key} pharmacy`);
      assert.equal(Boolean(p.warehouse_id), role.startsWith("warehouse"), `${key} warehouse`);
      const { a } = await one("select public.user_access($1) a", [U[key]]);
      assert.equal(a.membership?.roleLabel ?? null, label, key);
    }
  });

  test("the platform admin sees organizations but no staff, and cannot manage them", async () => {
    const r = await h.call(
      U.platform,
      `select (select count(*) from organizations)::int orgs, (select count(*) from organization_memberships)::int members,
              (select array_agg(id) from profiles) profiles,
              (select count(*) from audit_logs where entity_type = 'organization_membership')::int staff_log`
    );
    assert.deepEqual([r.orgs >= 3, r.members, r.profiles, r.staff_log], [true, 0, [U.platform], 0]);
    await assert.rejects(h.add(U.platform, "nobody@test.local", "pharmacy_staff"), /Only an organization admin/);
    await assert.rejects(h.update(U.platform, M.pharmacyStaff, "pharmacy_manager"), /Only an organization admin/);
    await assert.rejects(h.remove(U.platform, M.pharmacyStaff), /Only an organization admin/);
    await assert.rejects(h.call(U.platform, "select public.admin_set_user_status($1, 'suspended', 'x')", [U.pharmacyStaff]), /permission denied/);
  });

  test("an organization admin sees their own staff only", async () => {
    const seen = async (userId) => (await asUser(userId, () => all("select user_id id from organization_memberships"))).map((r) => r.id).sort();
    assert.deepEqual(await seen(U.pharmacyAdmin), [U.pharmacyAdmin, U.pharmacyStaff].sort());
    assert.deepEqual(await seen(U.warehouseAdmin), [U.warehouseAdmin, U.warehouseStaff, U.driver].sort());
    const profiles = (await asUser(U.pharmacyAdmin, () => all("select id from profiles"))).map((r) => r.id).sort();
    assert.deepEqual(profiles, [U.pharmacyAdmin, U.pharmacyStaff].sort());
    const log = await h.call(U.pharmacyAdmin, "select count(*)::int c from audit_logs where action = 'member.added'");
    assert.equal(log.c, 1, "their own staff log");
  });

  test("staff and drivers cannot manage anyone or see colleagues", async () => {
    for (const key of ["pharmacyStaff", "warehouseStaff", "driver", "nobody"]) {
      await assert.rejects(h.add(U[key], "nobody@test.local", "pharmacy_staff"), /Only an organization admin/, key);
      await assert.rejects(h.update(U[key], M.pharmacyStaff, "pharmacy_manager"), /Only an organization admin/, key);
      await assert.rejects(h.remove(U[key], M.pharmacyStaff), /Only an organization admin/, key);
      assert.ok((await h.call(U[key], "select count(*)::int c from organization_memberships")).c <= 1, key);
      assert.equal((await h.call(U[key], "select count(*)::int c from profiles")).c, 1, key);
    }
  });

  test("nobody raises their own role, by any path", async () => {
    await assert.rejects(h.update(U.pharmacyAdmin, M.pharmacyAdmin, "pharmacy_staff"), /your own role/);
    for (const key of ["pharmacyStaff", "pharmacyAdmin", "platform"]) {
      for (const sql of [
        "update profiles set platform_role = 'main_admin' where id = auth.uid()",
        "update profiles set role = 'pharmacy_admin' where id = auth.uid()",
        "update profiles set pharmacy_id = null where id = auth.uid()",
        "update organization_memberships set role = 'pharmacy_manager' where user_id = auth.uid()",
      ]) {
        await assert.rejects(asUser(U[key], () => db.query(sql)), /permission denied/, `${key}: ${sql}`);
      }
    }
    for (const fn of ["sync_profile_role(auth.uid())", "profile_role_summary(auth.uid(), 'main_admin')"]) {
      await assert.rejects(h.call(U.pharmacyStaff, `select public.${fn}`), /permission denied/, fn);
    }
  });

  test("an admin cannot touch another organization or give a role outside their own type", async () => {
    await assert.rejects(h.update(U.pharmacyAdmin, M.otherStaff, "pharmacy_manager"), /Member not found/);
    await assert.rejects(h.remove(U.pharmacyAdmin, M.otherStaff), /Member not found/);
    await assert.rejects(h.add(U.pharmacyAdmin, "otherstaff@test.local", "pharmacy_staff"), /already belongs/);
    await assert.rejects(h.add(U.pharmacyAdmin, "platform@test.local", "pharmacy_staff"), /platform admin cannot join/);
    for (const role of ["delivery_operator", "warehouse_manager", "main_admin", "platform_admin"]) {
      await assert.rejects(h.update(U.pharmacyAdmin, M.pharmacyStaff, role), /organization type|foreign key|role/i, role);
    }
    assert.equal((await h.profile(U.pharmacyStaff)).role, "pharmacy_staff");
  });

  test("an admin promotes, suspends, reactivates, removes and re-adds staff", async () => {
    await h.update(U.warehouseAdmin, M.warehouseStaff, "warehouse_manager");
    assert.equal((await h.profile(U.warehouseStaff)).role, "warehouse_admin");
    await h.update(U.warehouseStaff, M.driver, "delivery_operator", "suspended");
    assert.equal((await one("select public.user_access($1) a", [U.driver])).a.state, "membership_suspended");
    await h.update(U.warehouseAdmin, M.driver, "delivery_operator", "active");
    assert.equal((await one("select public.user_access($1) a", [U.driver])).a.state, "active");
    await h.update(U.warehouseAdmin, M.warehouseStaff, "warehouse_staff");

    await assert.rejects(h.update(U.warehouseAdmin, M.warehouseStaff, "warehouse_staff", "deactivated"), /active or suspended/);
    await h.remove(U.warehouseAdmin, M.warehouseStaff);
    assert.deepEqual(Object.values(await h.profile(U.warehouseStaff)), ["user", null, null]);
    await assert.rejects(h.update(U.warehouseAdmin, M.warehouseStaff, "warehouse_staff"), /was removed/);
    await h.add(U.warehouseAdmin, "warehousestaff@test.local", "warehouse_staff");
    assert.equal((await h.profile(U.warehouseStaff)).role, "warehouse_staff");
  });

  test("someone removed here and hired elsewhere cannot be switched back on here", async () => {
    await h.remove(U.pharmacyAdmin, M.pharmacyStaff);
    await h.add(U.warehouseAdmin, "pharmacystaff@test.local", "warehouse_staff");
    assert.equal((await h.profile(U.pharmacyStaff)).role, "warehouse_staff");
    await assert.rejects(h.add(U.pharmacyAdmin, "pharmacystaff@test.local", "pharmacy_staff"), /already belongs/);
    // Not even the backend's service role or the SQL editor.
    for (const role of ["service_role", "postgres"]) {
      await assert.rejects(
        asRole(role, () => db.query("update organization_memberships set status = 'active' where id = $1", [M.pharmacyStaff])),
        /already belongs|permission denied/
      );
    }
  });

  test("a driver who gets another role is unlinked from the driver records", async () => {
    await db.query(
      "insert into cold_chain_drivers (full_name, phone, licence_number, licence_expiry, organization_id, profile_id) values ('Driver One', '+94 77 123 4567', 'L-1', '2030-01-01', $1, $2)",
      [await h.orgOf(U.driver), U.driver]
    );
    await h.update(U.warehouseAdmin, M.driver, "delivery_operator");
    assert.equal((await one("select profile_id from cold_chain_drivers where licence_number = 'L-1'")).profile_id, U.driver);
    await h.update(U.warehouseAdmin, M.driver, "warehouse_staff");
    assert.equal((await one("select profile_id from cold_chain_drivers where licence_number = 'L-1'")).profile_id, null);
    await h.update(U.warehouseAdmin, M.driver, "delivery_operator");
  });

  test("an organization in use keeps its last admin", async () => {
    for (const sql of [
      "update organization_memberships set role = 'pharmacy_staff' where id = $1",
      "update organization_memberships set status = 'suspended' where id = $1",
      "update organization_memberships set status = 'deactivated' where id = $1",
      "delete from organization_memberships where id = $1",
    ]) {
      await assert.rejects(db.query(sql, [M.otherAdmin]), /at least one admin/, sql);
    }
    await assert.rejects(db.query("delete from auth.users where id = $1", [U.otherAdmin]), /at least one admin/);
    // With a second admin, the first may go.
    await h.update(U.otherAdmin, M.otherStaff, "pharmacy_manager");
    await h.remove(U.otherStaff, M.otherAdmin);
    await assert.rejects(db.query("update organization_memberships set status = 'suspended' where id = $1", [M.otherStaff]), /at least one admin/);
    // A closed organization and its accounts can be cleaned up.
    await h.call(U.platform, "select public.admin_set_organization_status($1, 'deactivated', 'Closed')", [await h.orgOf(U.otherStaff)]);
    await db.query("delete from auth.users where id = $1", [U.otherStaff]);
    assert.equal((await one("select count(*)::int c from profiles where id = $1", [U.otherStaff])).c, 0);
  });

  test("contradictory states are refused", async () => {
    const warehouse = (await one("select id from warehouses limit 1")).id;
    await assert.rejects(db.query("update profiles set warehouse_id = $2 where id = $1", [U.pharmacyAdmin, warehouse]), /follow organization_memberships/);
    await assert.rejects(db.query("update profiles set role = 'warehouse_admin' where id = $1", [U.pharmacyAdmin]), /follow organization_memberships/);
    await assert.rejects(db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.pharmacyAdmin]), /works in an organization/);
    await assert.rejects(
      asRole("service_role", () => db.query("update profiles set role = 'pharmacy_admin' where id = $1", [U.nobody])),
      /permission denied/
    );
    // The check constraints hold even with the trigger off.
    await db.exec("alter table profiles disable trigger profiles_keep_role_summary");
    try {
      await assert.rejects(db.query("update profiles set warehouse_id = $2 where id = $1", [U.pharmacyAdmin, warehouse]), /profiles_role_consistent/);
      await assert.rejects(db.query("update profiles set role = 'platform_admin' where id = $1", [U.nobody]), /profiles_role_consistent/);
      await assert.rejects(db.query("update profiles set role = 'admin' where id = $1", [U.nobody]), /profiles_role_check/);
    } finally {
      await db.exec("alter table profiles enable trigger profiles_keep_role_summary");
    }
  });

  test("the platform admin's test modes keep working", async () => {
    for (const [mode, label] of [["pharmacy", "Pharmacy admin"], ["warehouse", "Warehouse admin"]]) {
      await h.call(U.platform, "select public.set_workspace_mode($1)", [mode]);
      const { a } = await one("select public.user_access($1) a", [U.platform]);
      assert.deepEqual([a.state, a.platformRole, a.membership.roleLabel, a.organization.isTest], ["active", "main_admin", label, true]);
      assert.equal((await h.profile(U.platform)).role, "platform_admin");
      const real = await h.call(U.platform, "select count(*)::int c from profiles where id <> auth.uid()");
      assert.equal(real.c, 0, `no real accounts in ${mode} mode`);
    }
    await h.call(U.platform, "select public.set_workspace_mode('platform')");
    assert.equal((await one("select public.user_access($1) a", [U.platform])).a.state, "platform");
  });
});

describe("the migration on existing accounts", () => {
  test("old values are replaced by the real role, access does not change, and it can run twice", async () => {
    const database = await createDatabase({ seeds: [], before: MIGRATION });
    const { db, one, all, migrate } = database;
    const h = helpers(database);
    const platform = await h.signUp("platform@test.local");
    await db.query("update profiles set platform_role = 'main_admin' where id = $1", [platform]);
    const warehouseAdmin = await h.register("wa@test.local", "warehouse");
    const pharmacyAdmin = await h.register("pa@test.local", "pharmacy");
    const loose = await h.signUp("loose@test.local");
    for (const id of [warehouseAdmin, pharmacyAdmin]) await h.call(platform, "select public.admin_set_organization_status($1, 'active')", [await h.orgOf(id)]);
    const driver = await h.signUp("dr@test.local");
    await h.add(warehouseAdmin, "dr@test.local", "delivery_operator");
    // An organization without an admin, as some are today: the migration must
    // not fail on it.
    const pharmacyStaff = await h.signUp("ps@test.local");
    const orphan = (await one("insert into organizations (name, type, status, approved_at) values ('No admin', 'pharmacy', 'active', now()) returning id")).id;
    await db.query("insert into organization_memberships (user_id, organization_id, role) values ($1, $2, 'pharmacy_staff')", [pharmacyStaff, orphan]);
    // Contradictions found in the old columns.
    await db.query("update profiles set role = 'admin' where id = $1", [warehouseAdmin]);
    await db.query("update profiles set role = 'pharmacy_staff', pharmacy_id = (select id from pharmacies limit 1) where id = $1", [loose]);

    const ids = [platform, warehouseAdmin, pharmacyAdmin, loose, driver, pharmacyStaff];
    const access = async () =>
      (await all("select public.user_access(id) a from unnest($1::uuid[]) id", [ids])).map(({ a }) => [
        a.state, a.platformRole, a.membership?.role, a.membership?.isManager, a.organization?.id, a.organization?.pharmacyId, a.organization?.warehouseId,
      ]);
    const before = await access();
    await migrate(MIGRATION);
    await migrate(MIGRATION);
    assert.deepEqual(await access(), before);

    const roles = new Map((await all("select id, role from profiles")).map((r) => [r.id, r.role]));
    assert.deepEqual(ids.map((id) => roles.get(id)), ["platform_admin", "warehouse_admin", "pharmacy_admin", "user", "warehouse_driver", "pharmacy_staff"]);
    assert.equal((await h.profile(loose)).pharmacy_id, null);
  });
});
