// Main Admin test mode (20261219000000_admin_test_mode.sql): Pharmacy and
// Warehouse mode open the owner's own test organizations, never a real one.

import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "../support/pglite.mjs";

let db, one, all, asUser;
const U = {};
let REAL_PH, REAL_WH, REAL_WH_ORG;

const denied = (promise, pattern = /permission denied|violates row-level security/) => assert.rejects(promise, pattern);
const switchTo = (user, mode) => asUser(user, async () => (await one("select public.set_workspace_mode($1) a", [mode])).a);
const access = async (user) => (await one("select public.user_access($1) a", [user])).a;
const count = (table) => one(`select count(*)::int c from ${table}`).then((r) => r.c);

before(async () => {
  ({ db, one, all, asUser } = await createDatabase());
  const account = async (email) => (await one("insert into auth.users (email) values ($1) returning id", [email])).id;
  U.owner = await account("owner@test");
  await db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.owner]);
  U.staff = await account("staff@test");
  ({ id: REAL_PH } = await one("select id from pharmacies where code = 'SAMPLE-PH-COL'"));
  ({ id: REAL_WH, organization_id: REAL_WH_ORG } = await one("select id, organization_id from warehouses where code = 'SAMPLE-CMB'"));
  await db.query("insert into organization_memberships (user_id, organization_id, role) values ($1, $2, 'warehouse_staff')", [U.staff, REAL_WH_ORG]);
});

describe("switching mode", () => {
  test("the owner starts in platform mode", async () => {
    const a = await access(U.owner);
    assert.deepEqual([a.state, a.workspaceMode, a.membership, a.organization], ["platform", "platform", null, null]);
  });

  test("Pharmacy mode creates the test pharmacy and opens it as its manager", async () => {
    const a = await switchTo(U.owner, "pharmacy");
    assert.deepEqual(
      [a.state, a.workspaceMode, a.platformRole, a.membership.role, a.organization.name, a.organization.isTest],
      ["active", "pharmacy", "main_admin", "pharmacy_manager", "PharmaTwin Test Pharmacy", true]
    );
    assert.ok(a.organization.pharmacyId);
    assert.ok(await one("select 1 from audit_logs where action = 'workspace_mode.changed' and actor_id = $1", [U.owner]));
  });

  test("Warehouse mode creates the test warehouse, which supplies the test pharmacy", async () => {
    const a = await switchTo(U.owner, "warehouse");
    assert.deepEqual([a.state, a.workspaceMode, a.membership.role, a.organization.name], ["active", "warehouse", "warehouse_manager", "PharmaTwin Test Warehouse"]);
    const ph = await one("select p.warehouse_id from pharmacies p join organizations o on o.id = p.organization_id where o.is_test");
    assert.equal(ph.warehouse_id, a.organization.warehouseId);
  });

  test("switching again reuses the test organizations; back to platform mode", async () => {
    await switchTo(U.owner, "pharmacy");
    await switchTo(U.owner, "warehouse");
    assert.equal((await one("select count(*)::int c from organizations where is_test")).c, 2);
    assert.equal((await one("select count(*)::int c from organization_memberships where user_id = $1", [U.owner])).c, 2);
    const a = await switchTo(U.owner, "platform");
    assert.deepEqual([a.state, a.workspaceMode, a.organization], ["platform", "platform", null]);
  });

  test("nobody else can switch, and the mode is not writable directly", async () => {
    await denied(switchTo(U.staff, "pharmacy"), /Only the Main Admin/);
    await assert.rejects(switchTo(U.owner, "delivery"), /Choose platform, pharmacy or warehouse/);
    await asUser(U.owner, () => denied(db.query("update profiles set workspace_mode = 'pharmacy' where id = $1", [U.owner])));
    await db.exec("grant update on public.profiles to service_role");
    await db.exec("set role service_role");
    try {
      await assert.rejects(db.query("update profiles set workspace_mode = 'pharmacy' where id = $1", [U.owner]), /set_workspace_mode/);
    } finally {
      await db.exec("reset role");
      await db.exec("revoke update on public.profiles from service_role");
      await db.exec("grant update (role, status, pharmacy_id, full_name) on public.profiles to service_role");
    }
    await asUser(U.owner, () => denied(db.query("select public.ensure_test_organization('pharmacy')")));
  });
});

describe("real organizations stay private", () => {
  test("in Pharmacy mode the owner reads the test pharmacy only", async () => {
    await switchTo(U.owner, "pharmacy");
    await asUser(U.owner, async () => {
      assert.equal((await one("select count(*)::int c from sales where pharmacy_id = $1", [REAL_PH])).c, 0);
      assert.equal(await count("warehouse_stock"), 0, "no real warehouse stock");
      assert.equal((await one("select count(*)::int c from pharmacy_inventory where pharmacy_id = $1", [REAL_PH])).c, 0);
      assert.ok((await one("select count(*)::int c from pharmacies where name = 'PharmaTwin Test Pharmacy'")).c === 1);
    });
  });

  test("a platform administrator cannot join a real organization", async () => {
    await assert.rejects(
      db.query("insert into organization_memberships (user_id, organization_id, role) values ($1, $2, 'warehouse_manager')", [U.owner, REAL_WH_ORG]),
      /only belong to a test organization/
    );
  });

  test("test and real organizations cannot trade", async () => {
    const testPh = (await one("select p.id from pharmacies p join organizations o on o.id = p.organization_id where o.is_test")).id;
    const testWh = (await one("select w.id from warehouses w join organizations o on o.id = w.organization_id where o.is_test")).id;
    await assert.rejects(db.query("update pharmacies set warehouse_id = $1 where id = $2", [REAL_WH, testPh]), /cannot trade/);
    await assert.rejects(db.query("update pharmacies set warehouse_id = $1 where id = $2", [testWh, REAL_PH]), /cannot trade/);
    await assert.rejects(
      db.query("insert into purchase_orders (pharmacy_id, warehouse_id) values ($1, $2)", [testPh, REAL_WH]),
      /cannot trade/
    );
  });

  test("a test order flows from the test pharmacy to the test warehouse", async () => {
    const testPh = (await one("select p.id from pharmacies p join organizations o on o.id = p.organization_id where o.is_test")).id;
    const med = (await one("select id from medicines where name = 'Salbutamol'")).id;
    const order = await one("select * from pharmacy_create_order($1, null, $2::jsonb)", [testPh, JSON.stringify([{ medicineId: med, quantity: 1 }])]);
    assert.ok(order.id);
    await switchTo(U.owner, "warehouse");
    await asUser(U.owner, async () => {
      assert.equal((await count("purchase_orders")) >= 1, true);
      assert.equal((await one("select count(*)::int c from purchase_orders where warehouse_id = $1", [REAL_WH])).c, 0);
    });
    await asUser(U.staff, async () => assert.equal((await one("select count(*)::int c from purchase_orders where pharmacy_id = $1", [testPh])).c, 0));
  });

  test("test organizations are left out of the platform totals", async () => {
    const o = await asUser(U.owner, async () => (await one("select public.platform_overview() o")).o);
    const orgs = o.organizations.reduce((n, g) => n + g.count, 0);
    assert.equal(orgs, (await one("select count(*)::int c from organizations where not is_test")).c);
    assert.equal(o.activity.sales30Days, undefined);
  });
});
