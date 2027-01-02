// Tenant isolation tests for the multi-tenant platform (row level security).
//
// Runs every migration and the sample seeds in an in-memory PostgreSQL
// (PGlite) with minimal Supabase stubs, then signs in as users of:
//   Pharmacy A (SAMPLE-PH-COL) and Pharmacy B (SAMPLE-PH-KDY), each with a
//   manager and a staff member; the warehouse that supplies both (SAMPLE-CMB),
//   manager, staff and two drivers (the warehouse runs its own deliveries, each
//   driver has one trip); a second warehouse W2 with its own manager and fleet;
//   a pending pharmacy organization; the Main Admin (platform owner); an
//   account with no organization; and a signed-out (anon) request.
//
// Each organization row is created by the migrations' triggers when the seeds
// insert pharmacies and warehouses, exactly as on the live database.

import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const SUPABASE_STUBS = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create publication supabase_realtime;
`;

let db;
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const all = async (sql, params) => (await db.query(sql, params)).rows;
const denied = (promise) => assert.rejects(promise, /permission denied|violates row-level security/);

async function asUser(userId, fn) {
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

async function asAnon(fn) {
  await db.exec("set role anon");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}

const count = async (table, where = "true", params) =>
  (await one(`select count(*)::int c from ${table} where ${where}`, params)).c;

async function account(email) {
  return (await one("insert into auth.users (email) values ($1) returning id", [email])).id;
}

async function member(email, organizationId, role) {
  const id = await account(email);
  await db.query("insert into organization_memberships (user_id, organization_id, role) values ($1, $2, $3)", [id, organizationId, role]);
  return id;
}

const ORG = {};
const U = {};
let PH_A, PH_B, WH, shipA, shipB, batchesToA;

before(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  const dir = path.join(ROOT, "supabase/migrations");
  for (const file of fs.readdirSync(dir).sort()) await db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
  for (const file of ["sample_warehouse.sql", "sample_pharmacy.sql", "sample_articles.sql"]) {
    await db.exec(fs.readFileSync(path.join(ROOT, "supabase/seed", file), "utf8"));
  }

  ({ id: PH_A, organization_id: ORG.A } = await one("select id, organization_id from pharmacies where code = 'SAMPLE-PH-COL'"));
  ({ id: PH_B, organization_id: ORG.B } = await one("select id, organization_id from pharmacies where code = 'SAMPLE-PH-KDY'"));
  ({ id: WH, organization_id: ORG.W } = await one("select id, organization_id from warehouses where code = 'SAMPLE-CMB'"));
  ORG.W2 = (await one("insert into warehouses (code, name) values ('TEST-W2', 'Second Warehouse') returning organization_id")).organization_id;
  ORG.P = (await one("insert into organizations (name, type, status) values ('Pending Pharmacy', 'pharmacy', 'pending') returning id")).id;
  await db.query("insert into pharmacies (code, name, organization_id) values ('TEST-PENDING', 'Pending Pharmacy', $1)", [ORG.P]);

  U.aManager = await member("a.manager@test", ORG.A, "pharmacy_manager");
  U.aStaff = await member("a.staff@test", ORG.A, "pharmacy_staff");
  U.bManager = await member("b.manager@test", ORG.B, "pharmacy_manager");
  U.bStaff = await member("b.staff@test", ORG.B, "pharmacy_staff");
  U.wManager = await member("w.manager@test", ORG.W, "warehouse_manager");
  U.wStaff = await member("w.staff@test", ORG.W, "warehouse_staff");
  U.driver1 = await member("w.driver1@test", ORG.W, "delivery_operator");
  U.driver2 = await member("w.driver2@test", ORG.W, "delivery_operator");
  U.driver3 = await member("w.driver3@test", ORG.W, "delivery_operator");
  U.w2Manager = await member("w2.manager@test", ORG.W2, "warehouse_manager");
  U.pending = await member("pending@test", ORG.P, "pharmacy_manager");
  U.mainAdmin = await account("main.admin@test");
  U.nobody = await account("nobody@test");
  await db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.mainAdmin]);

  // Fleet: two drivers, trucks and devices of the warehouse; one set of W2.
  const fleet = async (org, n) => ({
    device: (await one("insert into cold_chain_devices (device_code, key_hash, organization_id) values ($1, repeat('a', 64), $2) returning id", [`ESP32-T${n}`, org])).id,
    driver: (await one(
      "insert into cold_chain_drivers (full_name, phone, licence_number, licence_expiry, organization_id) values ($1, '+94771234567', $2, '2030-01-01', $3) returning id",
      [`Driver ${n}`, `LIC-${n}`, org]
    )).id,
    truck: (await one(
      "insert into cold_chain_trucks (registration_number, truck_type, is_refrigerated, organization_id) values ($1, 'standard_van', false, $2) returning id",
      [`WP-T${n}`, org]
    )).id,
  });
  const f1 = await fleet(ORG.W, 1);
  const f2 = await fleet(ORG.W, 2);
  await fleet(ORG.W2, 3);
  await db.query("update cold_chain_drivers set profile_id = $1 where id = $2", [U.driver1, f1.driver]);
  await db.query("update cold_chain_drivers set profile_id = $1 where id = $2", [U.driver2, f2.driver]);

  // One shipment to each pharmacy, monitored and on the road.
  const dispatch = async (pharmacy, medicine) => {
    const med = (await one("select id from medicines where name = $1", [medicine])).id;
    const order = await one("select * from pharmacy_create_order($1, null, $2::jsonb)", [pharmacy, JSON.stringify([{ medicineId: med, quantity: 1 }])]);
    return (await one("select * from pharmacy_dispatch_order($1, null)", [order.id])).id;
  };
  shipA = await dispatch(PH_A, "Salbutamol");
  shipB = await dispatch(PH_B, "Metformin");
  const monitor = (shipment, f) =>
    db.query(
      `insert into cold_chain_shipments (shipment_id, pharmacy_id, device_id, driver_id, truck_id, storage_condition, temp_min_c, temp_max_c,
         started_at, trip_status, trip_started_at)
       values ($1, (select pharmacy_id from shipments where id = $1), $2, $3, $4, 'cool', 2, 8, now() - interval '1 hour', 'in_transit', now() - interval '1 hour')`,
      [shipment, f.device, f.driver, f.truck]
    );
  await monitor(shipA, f1);
  await monitor(shipB, f2);
  for (const s of [shipA, shipB]) {
    await db.query(
      "insert into cold_chain_readings (shipment_id, pharmacy_id, source, recorded_at, temperature_c, humidity_pct) values ($1, (select pharmacy_id from shipments where id = $1), 'device', now(), 5, 60)",
      [s]
    );
  }

  // QR labels for every batch shipped to A (the warehouse prints them).
  batchesToA = (await all("select distinct batch_id from shipment_items where pharmacy_id = $1", [PH_A])).map((r) => r.batch_id);
  for (const b of batchesToA) {
    await db.query("insert into batch_qr_codes (batch_id, code, payload) values ($1, $2, $2) on conflict do nothing", [b, `QR-${b}`]);
  }
});

describe("organizations created by the migrations", () => {
  test("every pharmacy and warehouse has an organization of its own type; the warehouse carries its shipments", async () => {
    assert.equal(await count("pharmacies p join organizations o on o.id = p.organization_id", "o.type <> 'pharmacy'"), 0);
    assert.equal(await count("warehouses w join organizations o on o.id = w.organization_id", "o.type <> 'warehouse'"), 0);
    assert.equal((await one("select delivery_organization_id d from shipments where id = $1", [shipA])).d, ORG.W);
    assert.equal((await one("select delivery_organization_id d from shipments where id = $1", [shipB])).d, ORG.W);
    assert.equal(await count("organizations", "type = 'delivery' and status <> 'deactivated'"), 0, "no active delivery organization");
  });
});

describe("Pharmacy A cannot read or modify Pharmacy B's data", () => {
  const PHARMACY_TABLES = [
    "pharmacy_inventory", "sales", "sale_items", "stock_movements", "reorder_settings", "pharmacy_forecast_runs",
    "pharmacy_demand_forecasts", "reorder_recommendations", "pharmacy_alerts", "purchase_orders", "purchase_order_items",
    "shipments", "shipment_items", "shipment_discrepancies", "return_requests", "return_items",
    "cold_chain_shipments", "cold_chain_readings", "cold_chain_alerts", "cold_chain_risk_predictions", "cold_chain_issues",
    "pharmacy_inventory_overview",
  ];

  test("A's manager and staff read their own rows and none of B's", async () => {
    for (const user of [U.aManager, U.aStaff]) {
      await asUser(user, async () => {
        for (const t of PHARMACY_TABLES) assert.equal(await count(t, "pharmacy_id = $1", [PH_B]), 0, `${t}: B rows`);
        for (const t of ["pharmacy_inventory", "sales", "stock_movements", "purchase_orders", "shipments", "cold_chain_readings"]) {
          assert.ok((await count(t, "pharmacy_id = $1", [PH_A])) > 0, `${t}: own rows`);
        }
        assert.deepEqual((await all("select id from pharmacies")).map((r) => r.id), [PH_A], "pharmacies: only A");
      });
    }
  });

  test("B is equally isolated from A", async () => {
    await asUser(U.bStaff, async () => {
      for (const t of PHARMACY_TABLES) assert.equal(await count(t, "pharmacy_id = $1", [PH_A]), 0, `${t}: A rows`);
      assert.ok((await count("sales", "pharmacy_id = $1", [PH_B])) > 0);
    });
  });

  test("QR records: A reads only the labels of batches shipped to A; B reads none of them", async () => {
    await asUser(U.aStaff, async () => {
      const seen = (await all("select batch_id from batch_qr_codes")).map((r) => r.batch_id);
      assert.ok(seen.length > 0);
      assert.ok(seen.every((b) => batchesToA.includes(b)));
    });
    const onlyA = (await all("select distinct batch_id from shipment_items where pharmacy_id = $1 except select distinct batch_id from shipment_items where pharmacy_id = $2", [PH_A, PH_B])).map((r) => r.batch_id);
    await asUser(U.bStaff, async () => {
      for (const b of onlyA) assert.equal(await count("batch_qr_codes", "batch_id = $1", [b]), 0);
    });
  });

  test("A cannot write B's (or its own) inventory, sales or analytics, nor call the stock functions", async () => {
    await asUser(U.aManager, async () => {
      await denied(db.query("update pharmacy_inventory set quantity_on_hand = 0 where pharmacy_id = $1", [PH_B]));
      await denied(db.query("delete from sales where pharmacy_id = $1", [PH_B]));
      await denied(db.query("insert into sales (pharmacy_id, subtotal, total_amount) values ($1, 0, 0)", [PH_B]));
      await denied(db.query("update reorder_recommendations set status = 'rejected' where pharmacy_id = $1", [PH_B]));
      await denied(db.query("update pharmacy_inventory set quantity_on_hand = 999 where pharmacy_id = $1", [PH_A]));
      await denied(db.query("select pharmacy_checkout($1, $2, gen_random_uuid(), '[]'::jsonb)", [PH_B, U.aManager]));
    });
  });
});

describe("pharmacies cannot see warehouse rack allocation", () => {
  const WAREHOUSE_TABLES = [
    "warehouse_zones", "warehouse_racks", "storage_locations", "warehouse_stock", "inventory_movements",
    "warehouse_order_fulfilments", "warehouse_order_picks", "warehouse_scan_events", "warehouse_integration_events",
    "warehouse_stock_overview", "storage_location_overview", "inventory_movement_overview",
  ];

  test("pharmacy users read no warehouse structure, stock, picks or movements", async () => {
    for (const user of [U.aManager, U.aStaff, U.bStaff]) {
      await asUser(user, async () => {
        for (const t of WAREHOUSE_TABLES) assert.equal(await count(t), 0, t);
        assert.equal(await count("warehouses"), 1, "only the supplier warehouse's own row");
      });
    }
  });

  test("the warehouse reads its structure, stock and the orders addressed to it, not pharmacy stock or sales", async () => {
    await asUser(U.wStaff, async () => {
      for (const t of ["warehouse_zones", "storage_locations", "warehouse_stock", "inventory_movements"]) assert.ok((await count(t)) > 0, t);
      assert.ok((await count("purchase_orders", "pharmacy_id = $1", [PH_A])) > 0);
      assert.ok((await count("purchase_orders", "pharmacy_id = $1", [PH_B])) > 0);
      for (const t of ["pharmacy_inventory", "sales", "sale_items", "stock_movements", "pharmacy_demand_forecasts", "reorder_recommendations"]) {
        assert.equal(await count(t), 0, t);
      }
      assert.equal(await count("cold_chain_drivers"), 0, "staff read no driver personal data");
    });
  });
});

describe("drivers see only their assigned trips and no inventory", () => {
  const NO_INVENTORY = [
    "shipment_items", "pharmacy_inventory", "warehouse_stock", "sales", "purchase_orders", "purchase_order_items",
    "stock_movements", "inventory_movements", "storage_locations", "warehouse_zones", "return_requests",
  ];

  test("the warehouse manager reads both shipments, their monitoring data and the warehouse's drivers", async () => {
    await asUser(U.wManager, async () => {
      const ids = (await all("select id from shipments")).map((r) => r.id);
      assert.ok(ids.includes(shipA) && ids.includes(shipB));
      assert.equal(await count("shipments", "warehouse_id is distinct from $1", [WH]), 0, "only its own warehouse's shipments");
      assert.equal(await count("cold_chain_readings", "shipment_id = any($1)", [[shipA, shipB]]), 2);
      assert.equal(await count("cold_chain_drivers"), 2, "own driver register");
      assert.equal(await count("cold_chain_trucks", "organization_id = $1", [ORG.W2]), 0);
    });
  });

  test("another warehouse reads none of them", async () => {
    await asUser(U.w2Manager, async () => {
      assert.equal(await count("shipments"), 0);
      assert.equal(await count("cold_chain_readings"), 0);
      assert.equal(await count("cold_chain_drivers"), 1);
      assert.equal(await count("cold_chain_trucks", "organization_id = $1", [ORG.W]), 0);
      assert.equal(await count("warehouse_stock"), 0);
    });
  });

  test("a driver reads only their own trip and no inventory; a driver with no trip reads none", async () => {
    await asUser(U.driver1, async () => {
      assert.deepEqual((await all("select shipment_id from cold_chain_shipments")).map((r) => r.shipment_id), [shipA]);
      assert.deepEqual((await all("select distinct shipment_id from cold_chain_readings")).map((r) => r.shipment_id), [shipA]);
      for (const t of NO_INVENTORY) assert.equal(await count(t), 0, t);
      assert.equal(await count("cold_chain_drivers"), 1, "own driver record only");
    });
    await asUser(U.driver2, async () => {
      assert.deepEqual((await all("select id from shipments")).map((r) => r.id), [shipB]);
    });
    await asUser(U.driver3, async () => {
      assert.equal(await count("shipments"), 0);
      assert.equal(await count("cold_chain_readings"), 0);
      assert.equal(await count("cold_chain_drivers"), 0);
    });
  });

  test("fleet must belong to the shipment's warehouse", async () => {
    const otherDriver = (await one("select id from cold_chain_drivers where organization_id = $1", [ORG.W2])).id;
    await assert.rejects(
      db.query("update cold_chain_shipments set driver_id = $1 where shipment_id = $2", [otherDriver, shipA]),
      /belongs to another warehouse/
    );
  });
});

describe("staff cannot do manager-only actions", () => {
  test("staff read only their own membership; managers read the organization's members and their profiles", async () => {
    await asUser(U.aStaff, async () => {
      assert.equal(await count("organization_memberships"), 1);
      assert.equal(await count("profiles"), 1);
    });
    await asUser(U.aManager, async () => {
      assert.equal(await count("organization_memberships"), 2);
      assert.equal(await count("organization_memberships", "organization_id <> $1", [ORG.A]), 0);
      assert.equal(await count("profiles"), 2);
    });
  });

  test("staff cannot read the audit log; managers read only their organization's entries", async () => {
    assert.ok((await count("audit_logs", "organization_id = $1", [ORG.A])) > 0, "seed wrote audit entries");
    await asUser(U.aStaff, async () => assert.equal(await count("audit_logs"), 0));
    await asUser(U.aManager, async () => {
      assert.ok((await count("audit_logs")) > 0);
      assert.equal(await count("audit_logs", "organization_id is distinct from $1", [ORG.A]), 0);
    });
  });

  test("drivers cannot read the driver register; the warehouse manager can", async () => {
    await asUser(U.driver1, async () => assert.equal(await count("cold_chain_drivers", "profile_id is distinct from $1", [U.driver1]), 0));
    await asUser(U.wManager, async () => assert.equal(await count("cold_chain_drivers"), 2));
  });

  test("neither staff nor managers can add members or change roles directly", async () => {
    for (const user of [U.aStaff, U.aManager]) {
      await asUser(user, async () => {
        await denied(db.query("insert into organization_memberships (user_id, organization_id, role) values ($1, $2, 'pharmacy_manager')", [U.nobody, ORG.A]));
        await denied(db.query("update organization_memberships set role = 'pharmacy_manager'"));
        await denied(db.query("update pharmacies set tax_rate_percent = 0"));
      });
    }
  });
});

describe("normal users cannot change their own role or their organization's status", () => {
  test("profile role, platform role and status are not writable", async () => {
    await asUser(U.aStaff, async () => {
      await denied(db.query("update profiles set role = 'admin' where id = $1", [U.aStaff]));
      await denied(db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.aStaff]));
      await denied(db.query("update profiles set status = 'active' where id = $1", [U.aStaff]));
    });
  });

  test("a pending organization's manager cannot approve it; organizations are not writable", async () => {
    await asUser(U.pending, async () => {
      await denied(db.query("update organizations set status = 'active' where id = $1", [ORG.P]));
      await denied(db.query("insert into organizations (name, type, status) values ('Mine', 'pharmacy', 'active')"));
    });
    await asUser(U.aManager, async () => denied(db.query("update organizations set status = 'suspended' where id = $1", [ORG.B])));
  });

  test("not even the backend's service role can grant a platform role", async () => {
    await db.exec("grant update on public.profiles to service_role");
    await db.exec("set role service_role");
    try {
      await assert.rejects(
        db.query("update profiles set platform_role = 'main_admin' where id = $1", [U.aStaff]),
        /only be changed from the SQL editor/
      );
    } finally {
      await db.exec("reset role");
      await db.exec("revoke update on public.profiles from service_role");
      await db.exec("grant update (full_name) on public.profiles to service_role");
    }
  });
});

describe("pending and suspended organizations", () => {
  test("a pending organization's user reads their organization row and nothing else", async () => {
    await asUser(U.pending, async () => {
      assert.deepEqual((await all("select status from organizations")).map((r) => r.status), ["pending"]);
      for (const t of ["pharmacies", "medicines", "batches", "events", "event_articles", "pharmacy_inventory", "shipments"]) {
        assert.equal(await count(t), 0, t);
      }
    });
  });

  test("suspending an organization removes its users' access until it is reactivated", async () => {
    await db.query("update organizations set status = 'suspended' where id = $1", [ORG.B]);
    await asUser(U.bStaff, async () => {
      assert.equal(await count("sales"), 0);
      assert.equal(await count("medicines"), 0);
      assert.equal(await count("organizations"), 1, "status page still shows the organization");
    });
    await db.query("update organizations set status = 'active' where id = $1", [ORG.B]);
    await asUser(U.bStaff, async () => assert.ok((await count("sales")) > 0));
  });
});

describe("platform administrators", () => {
  test("the platform owner reads organizations but no accounts, staff or workspace data", async () => {
    await asUser(U.mainAdmin, async () => {
      assert.ok((await count("organizations")) >= 5);
      assert.equal(await count("profiles"), 1, "only their own account");
      assert.equal(await count("organization_memberships"), 0);
      assert.equal(await count("audit_logs", "entity_type = 'organization_membership'"), 0, "no staff changes");
      for (const t of ["pharmacy_inventory", "sales", "warehouse_stock", "shipments", "cold_chain_readings", "cold_chain_drivers"]) {
        assert.equal(await count(t), 0, t);
      }
      assert.equal(await count("audit_logs", "module <> 'platform'"), 0, "no operational audit entries");
    });
  });

  test("an inspection session row grants nothing", async () => {
    await db.query("insert into admin_inspection_sessions (admin_id, organization_id, reason) values ($1, $2, 'Isolation test')", [U.mainAdmin, ORG.A]);
    await asUser(U.mainAdmin, async () => assert.equal(await count("pharmacy_inventory"), 0));
    await db.query("update admin_inspection_sessions set ended_at = now(), end_reason = 'ended' where ended_at is null");
  });

  test("an account in no organization reads nothing", async () => {
    await asUser(U.nobody, async () => {
      for (const t of ["organizations", "pharmacies", "warehouses", "medicines", "events", "event_articles", "shipments"]) {
        assert.equal(await count(t), 0, t);
      }
    });
  });
});

describe("an unauthenticated request gets nothing", () => {
  test("anon reads no row of any table or view in the public schema", async () => {
    const relations = (await all(
      "select table_name from information_schema.tables where table_schema = 'public' order by 1"
    )).map((r) => r.table_name);
    assert.ok(relations.length > 40);
    for (const relation of relations) {
      const result = await asAnon(() => db.query(`select count(*)::int c from public.${relation}`).then((r) => r.rows[0].c, (e) => e));
      assert.ok(result instanceof Error ? /permission denied/.test(result.message) : result === 0, `${relation}: ${result}`);
    }
  });
});
