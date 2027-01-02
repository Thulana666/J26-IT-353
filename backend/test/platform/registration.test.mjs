// Registration, access summary, member management, approval and platform
// settings (supabase/migrations/20261215000000_platform_access.sql), in an
// in-memory PostgreSQL with every migration and the sample seeds.

import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "../support/pglite.mjs";

let db, one, all, asUser, asRole;
const denied = (promise, pattern = /permission denied|Only/) => assert.rejects(promise, pattern);

// Creates the auth user the way Supabase signUp() does; the trigger does the rest.
async function signUp(email, metadata = {}) {
  return (await one("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [email, metadata])).id;
}

const register = (email, type, extra = {}) =>
  signUp(email, {
    full_name: "Contact Person",
    registration: { type, name: `${type} ${email}`, contact_person: "Contact Person", phone: "+94 77 123 4567", address: "Colombo", ...extra },
  });

const access = (userId) => one("select public.user_access($1) a", [userId]).then((r) => r.a);
const myAccess = (userId) => asUser(userId, () => one("select public.my_access() a")).then((r) => r.a);

const U = {};

before(async () => {
  ({ db, one, all, asUser, asRole } = await createDatabase());
  U.mainAdmin = await signUp("main@test.local");
  await db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.mainAdmin]);
});

describe("registration on the sign-up page", () => {
  test("a pharmacy registration creates a pending organization, its pharmacy and the manager membership", async () => {
    U.pharmacyManager = await register("ph.manager@test.local", "pharmacy", { registration_number: "PHC-123" });
    const a = await access(U.pharmacyManager);
    assert.equal(a.state, "pending");
    assert.equal(a.membership.role, "pharmacy_manager");
    assert.equal(a.membership.isManager, true);
    assert.equal(a.organization.type, "pharmacy");
    assert.ok(a.organization.pharmacyId);
    const org = await one("select * from organizations where id = $1", [a.organization.id]);
    assert.deepEqual([org.status, org.registration_number, org.email, org.created_by], ["pending", "PHC-123", "ph.manager@test.local", U.pharmacyManager]);
    const pharmacy = await one("select * from pharmacies where id = $1", [a.organization.pharmacyId]);
    assert.equal(pharmacy.organization_id, org.id);
    assert.equal(pharmacy.license_number, "PHC-123");
    assert.ok(await one("select 1 from audit_logs where action = 'organization.registered' and entity_id = $1", [org.id]));
    U.pharmacyOrg = org.id;
  });

  test("a warehouse registration gets its warehouse record; delivery organizations cannot register", async () => {
    U.warehouseManager = await register("wh.manager@test.local", "warehouse");
    const w = await access(U.warehouseManager);
    assert.ok(w.organization.warehouseId);
    assert.equal(w.membership.role, "warehouse_manager");
    U.warehouseOrg = w.organization.id;
    await assert.rejects(register("dl.manager@test.local", "delivery"), /Choose a pharmacy or warehouse/);
  });

  test("a failed registration creates nothing, not even the account", async () => {
    await assert.rejects(signUp("bad.type@test.local", { registration: { type: "super_admin", name: "Nope" } }), /Choose a pharmacy or warehouse/);
    await assert.rejects(signUp("bad.name@test.local", { registration: { type: "pharmacy", name: "x" } }), /organizations_name_check/);
    assert.equal((await one("select count(*)::int c from auth.users where email like 'bad.%'")).c, 0);
    assert.equal((await one("select count(*)::int c from profiles where email like 'bad.%'")).c, 0);
  });

  test("metadata cannot make anyone an admin or a member of an existing organization", async () => {
    const id = await signUp("sneaky@test.local", { platform_role: "main_admin", role: "admin", organization_id: U.pharmacyOrg });
    const a = await access(id);
    assert.deepEqual([a.state, a.platformRole, a.membership], ["no_organization", null, null]);
    assert.equal((await one("select role from profiles where id = $1", [id])).role, "user");
  });

  test("a pending organization's manager reads their organization and nothing else", async () => {
    await asUser(U.pharmacyManager, async () => {
      assert.equal((await one("select count(*)::int c from organizations")).c, 1);
      for (const t of ["pharmacies", "medicines", "events", "pharmacy_inventory"]) {
        assert.equal((await one(`select count(*)::int c from ${t}`)).c, 0, t);
      }
    });
  });

  test("with approval turned off, a new organization starts active", async () => {
    await db.query("update platform_settings set value = 'false' where key = 'registration_requires_approval'");
    try {
      const id = await register("instant@test.local", "warehouse");
      const a = await access(id);
      assert.equal(a.state, "active");
      assert.ok((await one("select approved_at from organizations where id = $1", [a.organization.id])).approved_at);
    } finally {
      await db.query("update platform_settings set value = 'true' where key = 'registration_requires_approval'");
    }
  });
});

describe("access summary", () => {
  test("users read their own summary; only the backend reads anyone's", async () => {
    assert.equal((await myAccess(U.pharmacyManager)).userId, U.pharmacyManager);
    assert.equal((await myAccess(U.mainAdmin)).state, "platform");
    await asUser(U.pharmacyManager, () => denied(db.query("select public.user_access($1)", [U.mainAdmin])));
    await asRole("anon", () => denied(db.query("select public.my_access()")));
  });
});

describe("Main Admin approval", () => {
  test("only the Main Admin approves; approval opens the workspace", async () => {
    for (const user of [U.pharmacyManager, U.warehouseManager]) {
      await asUser(user, () => denied(db.query("select public.admin_set_organization_status($1, 'active')", [U.pharmacyOrg])));
    }
    await asUser(U.mainAdmin, () => db.query("select public.admin_set_organization_status($1, 'active')", [U.pharmacyOrg]));
    const org = await one("select * from organizations where id = $1", [U.pharmacyOrg]);
    assert.deepEqual([org.status, org.approved_by, org.status_changed_by], ["active", U.mainAdmin, U.mainAdmin]);
    assert.equal((await access(U.pharmacyManager)).state, "active");
    await asUser(U.pharmacyManager, async () => assert.ok((await one("select count(*)::int c from medicines")).c > 0));
    const entry = await one("select * from audit_logs where action = 'organization.status_changed' and entity_id = $1", [U.pharmacyOrg]);
    assert.deepEqual([entry.actor_role, entry.details.from, entry.details.to], ["main_admin", "pending", "active"]);
    await asUser(U.mainAdmin, () => db.query("select public.admin_set_organization_status($1, 'active')", [U.warehouseOrg]));
  });

  test("rejection and suspension need a reason, shown on the status page; only pending registrations can be rejected", async () => {
    const id = await register("reject.me@test.local", "pharmacy");
    const org = (await access(id)).organization.id;
    await asUser(U.mainAdmin, async () => {
      await assert.rejects(db.query("select public.admin_set_organization_status($1, 'rejected')", [org]), /Give a reason/);
      await db.query("select public.admin_set_organization_status($1, 'rejected', 'Licence number could not be verified')", [org]);
      await assert.rejects(db.query("select public.admin_set_organization_status($1, 'rejected', 'again')", [U.pharmacyOrg]), /Only a pending/);
    });
    const a = await access(id);
    assert.deepEqual([a.state, a.organization.statusReason], ["rejected", "Licence number could not be verified"]);
  });

  test("suspending an account blocks it; nobody changes their own account", async () => {
    const id = await register("suspend.me@test.local", "pharmacy");
    await asUser(U.mainAdmin, async () => {
      await db.query("select public.admin_set_user_status($1, 'suspended', 'Shared password')", [id]);
      await assert.rejects(db.query("select public.admin_set_user_status($1, 'inactive')", [U.mainAdmin]), /your own account/);
    });
    assert.equal((await access(id)).state, "inactive");
    await asUser(U.pharmacyManager, () => denied(db.query("select public.admin_set_user_status($1, 'active')", [id])));
  });
});

describe("organization managers manage their members", () => {
  test("a manager adds an account that signed up to join; staff cannot", async () => {
    U.staff = await signUp("staff@test.local", { full_name: "New Staff" });
    U.staff2 = await signUp("staff2@test.local");
    assert.equal((await access(U.staff)).state, "no_organization");
    const member = await asUser(U.pharmacyManager, () => one("select public.org_add_member('STAFF@test.local', 'pharmacy_staff') id"));
    assert.ok(member.id);
    const a = await access(U.staff);
    assert.deepEqual([a.state, a.membership.role, a.organization.id], ["active", "pharmacy_staff", U.pharmacyOrg]);
    await asUser(U.staff, () => denied(db.query("select public.org_add_member('staff2@test.local', 'pharmacy_staff')")));
    U.staffMembership = member.id;
  });

  test("a manager cannot add a role of another organization type, a member of another organization, an admin or an unknown email", async () => {
    await asUser(U.pharmacyManager, async () => {
      await assert.rejects(db.query("select public.org_add_member('staff2@test.local', 'warehouse_staff')"), /does not belong to this organization type/);
      await assert.rejects(db.query("select public.org_add_member('wh.manager@test.local', 'pharmacy_staff')"), /already belongs/);
      await assert.rejects(db.query("select public.org_add_member('main@test.local', 'pharmacy_staff')"), /Platform administrators/);
      await assert.rejects(db.query("select public.org_add_member('nobody@test.local', 'pharmacy_staff')"), /No account uses this email/);
    });
  });

  test("a manager changes a member's role and status, not their own; another organization's manager cannot", async () => {
    await asUser(U.pharmacyManager, async () => {
      await db.query("select public.org_update_member($1, 'pharmacy_manager', 'suspended')", [U.staffMembership]);
      const self = (await one("select id from organization_memberships where user_id = $1", [U.pharmacyManager])).id;
      await assert.rejects(db.query("select public.org_update_member($1, 'pharmacy_staff', 'active')", [self]), /your own role/);
    });
    assert.equal((await access(U.staff)).state, "membership_suspended");
    await asUser(U.warehouseManager, () =>
      assert.rejects(db.query("select public.org_update_member($1, 'pharmacy_staff', 'active')", [U.staffMembership]), /Member not found/)
    );
    const entries = await all("select action from audit_logs where entity_type = 'organization_membership' order by created_at");
    assert.deepEqual(entries.map((e) => e.action).slice(-2), ["member.added", "member.updated"]);
  });

  test("a warehouse manager adds a driver, who reads none of the warehouse's stock", async () => {
    const driver = await signUp("driver@test.local", { full_name: "New Driver" });
    U.driver = driver;
    await asUser(U.warehouseManager, () => db.query("select public.org_add_member('driver@test.local', 'delivery_operator')"));
    const a = await access(driver);
    assert.deepEqual([a.state, a.membership.role, a.membership.roleLabel, a.organization.type], ["active", "delivery_operator", "Driver", "warehouse"]);
    await asUser(driver, async () => {
      for (const t of ["warehouses", "warehouse_zones", "warehouse_stock", "inventory_movements", "purchase_orders"]) {
        assert.equal((await one(`select count(*)::int c from ${t}`)).c, 0, t);
      }
      assert.equal((await one("select public.is_warehouse_staff() s")).s, false);
    });
    await asUser(U.pharmacyManager, () =>
      assert.rejects(db.query("select public.org_add_member('staff2@test.local', 'delivery_operator')"), /does not belong to this organization type/)
    );
  });

  test("a manager removes a member: access ends, the row and audit stay; not themselves, not another organization's", async () => {
    const self = (await one("select id from organization_memberships where user_id = $1", [U.pharmacyManager])).id;
    await asUser(U.warehouseManager, () => assert.rejects(db.query("select public.org_remove_member($1)", [U.staffMembership]), /Member not found/));
    await asUser(U.staff, () => denied(db.query("select public.org_remove_member($1)", [self])));
    await asUser(U.pharmacyManager, async () => {
      await assert.rejects(db.query("select public.org_remove_member($1)", [self]), /remove yourself/);
      await db.query("select public.org_remove_member($1)", [U.staffMembership]);
      await assert.rejects(db.query("select public.org_remove_member($1)", [U.staffMembership]), /already removed/);
    });
    const row = await one("select status from organization_memberships where id = $1", [U.staffMembership]);
    assert.equal(row.status, "deactivated");
    assert.equal((await access(U.staff)).state, "membership_deactivated");
    await asUser(U.staff, async () => {
      assert.equal((await one("select public.is_org_member($1) m", [U.pharmacyOrg])).m, false);
      assert.equal((await one("select count(*)::int c from pharmacy_inventory")).c, 0);
    });
    const entry = await one("select details from audit_logs where action = 'member.removed' and entity_id = $1", [U.staffMembership]);
    assert.equal(entry.details.userId, U.staff);
  });

  test("a removed member can be added again, here or by another organization", async () => {
    const again = await asUser(U.pharmacyManager, () => one("select public.org_add_member('staff@test.local', 'pharmacy_staff') id"));
    assert.equal(again.id, U.staffMembership);
    const a = await access(U.staff);
    assert.deepEqual([a.state, a.membership.role], ["active", "pharmacy_staff"]);
    assert.ok(await one("select 1 from audit_logs where action = 'member.readded' and entity_id = $1", [U.staffMembership]));

    await asUser(U.pharmacyManager, () => db.query("select public.org_remove_member($1)", [U.staffMembership]));
    await asUser(U.warehouseManager, () => db.query("select public.org_add_member('staff@test.local', 'warehouse_staff')"));
    const w = await access(U.staff);
    assert.deepEqual([w.state, w.organization.id], ["active", U.warehouseOrg]);
  });

  test("removing a driver unlinks their account from the warehouse's driver records", async () => {
    const record = await one(
      "insert into cold_chain_drivers (full_name, phone, licence_number, licence_expiry, organization_id, profile_id) values ('New Driver', '+94 77 123 4567', 'RM-DRV-1', '2030-01-01', $1, $2) returning id",
      [U.warehouseOrg, U.driver]
    );
    const membership = (await one("select id from organization_memberships where user_id = $1", [U.driver])).id;
    await asUser(U.warehouseManager, () => db.query("select public.org_remove_member($1)", [membership]));
    assert.equal((await one("select profile_id from cold_chain_drivers where id = $1", [record.id])).profile_id, null);
    assert.equal((await access(U.driver)).state, "membership_deactivated");
    const entry = await one("select details from audit_logs where action = 'member.removed' and entity_id = $1", [membership]);
    assert.equal(entry.details.driverRecordsUnlinked, 1);
  });

  test("members of a pending organization's manager cannot be managed until approval", async () => {
    const id = await register("pending.manager@test.local", "warehouse");
    await asUser(id, () => denied(db.query("select public.org_add_member('staff2@test.local', 'warehouse_staff')")));
  });
});

describe("platform settings", () => {
  test("only the Main Admin (platform owner) changes settings, with checked values", async () => {
    await asUser(U.pharmacyManager, () => denied(db.query("select public.set_platform_setting('registration_requires_approval', 'false')")));
    await asUser(U.mainAdmin, async () => {
      await assert.rejects(db.query("select public.set_platform_setting('registration_requires_approval', '\"no\"')"), /true or false/);
      await assert.rejects(db.query("select public.set_platform_setting('inspection_session_minutes', '600')"), /between 5 and 480/);
      await db.query("select public.set_platform_setting('inspection_session_minutes', '30')");
    });
    assert.equal((await one("select value from platform_settings where key = 'inspection_session_minutes'")).value, 30);
    await asUser(U.pharmacyManager, () => denied(db.query("update platform_settings set value = '1'")));
  });
});
