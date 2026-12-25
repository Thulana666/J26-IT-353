// 20261218000000_simplified_roles.sql on a database shaped like the live one
// before it: a delivery organization with a manager, two drivers, trucks, a
// sensor device and monitored shipments of the warehouse. The migration must
// move them into the warehouse and delete nothing.

import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createDatabase } from "../support/pglite.mjs";

const MIGRATION = "20261218000000_simplified_roles.sql";

let db, one, all, migrate, asUser;
const U = {};
let WH_ORG, DELIVERY, shipment, before_counts;

const counts = async () =>
  one(`select (select count(*) from organizations)::int orgs, (select count(*) from organization_memberships)::int members,
              (select count(*) from cold_chain_drivers)::int drivers, (select count(*) from cold_chain_trucks)::int trucks,
              (select count(*) from cold_chain_devices)::int devices, (select count(*) from shipments)::int shipments,
              (select count(*) from cold_chain_shipments)::int trips, (select count(*) from audit_logs)::int audit`);

before(async () => {
  ({ db, one, all, migrate, asUser } = await createDatabase({ before: MIGRATION }));
  WH_ORG = (await one("select organization_id from warehouses where code = 'SAMPLE-CMB'")).organization_id;
  DELIVERY = (await one("select id from organizations where type = 'delivery' and name = 'PharmaTwin Research Delivery'")).id;

  const account = async (email) => (await one("insert into auth.users (email) values ($1) returning id", [email])).id;
  const member = (user, org, role) => db.query("insert into organization_memberships (user_id, organization_id, role) values ($1, $2, $3)", [user, org, role]);
  U.manager = await account("dl.manager@test");
  U.driver = await account("driver.one@test");
  U.both = await account("both@test");
  U.super = await account("super@test");
  U.whManager = await account("wh.manager@test");
  await member(U.manager, DELIVERY, "delivery_manager");
  await member(U.driver, DELIVERY, "delivery_operator");
  await member(U.both, DELIVERY, "delivery_operator");
  await member(U.both, WH_ORG, "warehouse_staff");
  await member(U.whManager, WH_ORG, "warehouse_manager");
  await db.query("update profiles set platform_role = 'super_admin' where id = $1", [U.super]);

  const driver = (await one(
    "insert into cold_chain_drivers (full_name, phone, licence_number, licence_expiry, organization_id, profile_id) values ('Driver One', '+94771234567', 'LIC-1', '2030-01-01', $1, $2) returning id",
    [DELIVERY, U.driver]
  )).id;
  const truck = (await one("insert into cold_chain_trucks (registration_number, truck_type, is_refrigerated, organization_id) values ('WP-1', 'standard_van', false, $1) returning id", [DELIVERY])).id;
  const device = (await one("insert into cold_chain_devices (device_code, key_hash, organization_id) values ('ESP32-1', repeat('a', 64), $1) returning id", [DELIVERY])).id;

  const pharmacy = (await one("select id from pharmacies where code = 'SAMPLE-PH-COL'")).id;
  const med = (await one("select id from medicines where name = 'Salbutamol'")).id;
  const order = await one("select * from pharmacy_create_order($1, null, $2::jsonb)", [pharmacy, JSON.stringify([{ medicineId: med, quantity: 1 }])]);
  shipment = (await one("select * from pharmacy_dispatch_order($1, null)", [order.id])).id;
  await db.query(
    `insert into cold_chain_shipments (shipment_id, pharmacy_id, device_id, driver_id, truck_id, storage_condition, temp_min_c, temp_max_c, started_at, trip_status, trip_started_at)
     values ($1, $2, $3, $4, $5, 'cool', 2, 8, now(), 'in_transit', now())`,
    [shipment, pharmacy, device, driver, truck]
  );
  assert.equal((await one("select delivery_organization_id d from shipments where id = $1", [shipment])).d, DELIVERY);
  U.owner = await account("owner@test");
  await db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.owner]);
  await db.query("insert into admin_inspection_sessions (admin_id, organization_id, reason) values ($1, $2, 'Open before the change')", [U.owner, WH_ORG]);

  before_counts = await counts();
  await migrate(MIGRATION);
});

describe("delivery organizations are merged into the warehouse", () => {
  test("nothing is deleted", async () => {
    const after = await counts();
    for (const key of ["orgs", "members", "drivers", "trucks", "devices", "shipments", "trips"]) assert.equal(after[key], before_counts[key], key);
    assert.ok(after.audit > before_counts.audit, "the merge is audited");
  });

  test("the delivery organization is deactivated with a reason, and its fleet belongs to the warehouse", async () => {
    const org = await one("select status, status_reason from organizations where id = $1", [DELIVERY]);
    assert.equal(org.status, "deactivated");
    assert.match(org.status_reason, /Merged into/);
    for (const t of ["cold_chain_drivers", "cold_chain_trucks", "cold_chain_devices"]) {
      assert.equal((await one(`select count(*)::int c from ${t} where organization_id = $1`, [DELIVERY])).c, 0, t);
    }
    assert.equal((await one("select delivery_organization_id d from shipments where id = $1", [shipment])).d, WH_ORG);
    assert.ok(await one("select 1 from audit_logs where action = 'organization.merged' and entity_id = $1", [DELIVERY]));
  });

  test("drivers become the warehouse's drivers, the delivery manager its staff; an existing warehouse membership is kept", async () => {
    const role = async (user) => (await all("select role, status, organization_id from organization_memberships where user_id = $1 order by status", [user]));
    assert.deepEqual(await role(U.driver), [{ role: "delivery_operator", status: "active", organization_id: WH_ORG }]);
    assert.deepEqual(await role(U.manager), [{ role: "warehouse_staff", status: "active", organization_id: WH_ORG }]);
    const both = await role(U.both);
    assert.deepEqual(both.map((m) => [m.organization_id, m.role, m.status]), [
      [WH_ORG, "warehouse_staff", "active"],
      [DELIVERY, "delivery_operator", "deactivated"],
    ]);
    const access = (await one("select public.user_access($1) a", [U.driver])).a;
    assert.deepEqual([access.state, access.membership.roleLabel, access.organization.type], ["active", "Driver", "warehouse"]);
  });

  test("the driver still sees the trip; the warehouse manager runs the fleet", async () => {
    await asUser(U.driver, async () => {
      assert.deepEqual((await all("select shipment_id from cold_chain_shipments")).map((r) => r.shipment_id), [shipment]);
      assert.equal((await one("select count(*)::int c from warehouse_stock")).c, 0);
    });
    await asUser(U.whManager, async () => {
      assert.equal((await one("select count(*)::int c from cold_chain_drivers")).c, 1);
      assert.equal((await one("select count(*)::int c from cold_chain_trucks")).c, 1);
    });
  });

  test("the Super Admin becomes the Main Admin; open inspection sessions are closed", async () => {
    assert.equal((await one("select platform_role from profiles where id = $1", [U.super])).platform_role, "main_admin");
    assert.equal((await one("select count(*)::int c from admin_inspection_sessions where ended_at is null")).c, 0);
  });
});
