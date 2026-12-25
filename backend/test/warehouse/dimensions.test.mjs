// Database tests for the physical dimensions of Component 3: carton profiles,
// shelf presets, medicine cartons, location measurements, the sample
// measurements and the physical check in record_inventory_movement(). The fit
// figures come from the cases shared with the Python service
// (ai-service/tests/fixtures/packing_cases.json).

import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { linkLegacyRole } from "../support/tenancy.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const MIGRATION = "20261225000000_warehouse_physical_dimensions.sql";
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");
const FIXTURE = JSON.parse(read("ai-service/tests/fixtures/packing_cases.json"));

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
const rejects = (promise, pattern) => assert.rejects(promise, (e) => (assert.match(e.message, pattern), true));
const num = (value) => (value == null ? null : Number(value));

const SMALL = [20, 15, 10, 1.2, false];
const LARGE_SHELF = [120, 80, 60, 150, 5];

let count = 0;
async function newMedicine(carton = null, { condition = "ambient", controlled = false } = {}) {
  count += 1;
  const id = (await one(
    "insert into medicines (name, strength, storage_condition, is_controlled) values ($1, '1 mg', $2, $3) returning id",
    [`DIM Medicine ${count}`, condition, controlled]
  )).id;
  if (carton) await setCarton(id, carton);
  const batch = (await one("insert into batches (medicine_id, batch_number, expiry_date) values ($1, $2, current_date + 300) returning id", [id, `DIM-B${count}`])).id;
  return { id, batch };
}
const setCarton = (id, [l, w, h, kg, upright], profile = null) =>
  one("select * from warehouse_set_medicine_carton($1, $2, $3, $4, $5, $6, $7, $8, $9, 'warehouse_manager')", [id, l, w, h, kg, upright, profile, WH, staff]);

async function newLocation(shelf = null, { rack = RACK, capacity = 500 } = {}) {
  count += 1;
  const code = `DIM-${count}`;
  const id = (await one("insert into storage_locations (rack_id, code, capacity_units) values ($1, $2, $3) returning id", [rack, code, capacity])).id;
  if (shelf) await setShelf(id, shelf);
  return id;
}
const setShelf = (id, [l, w, h, load, clearance], source = "custom", preset = null) =>
  one("select * from warehouse_set_location_measurements($1, $2, $3, $4, $5, $6, $7, $8, $9, 'warehouse_manager')", [id, l, w, h, load, clearance, source, preset, staff]);

const receive = (medicine, quantity, location) =>
  one("select * from record_inventory_movement($1, 'receive', $2, null, $3)", [medicine.batch, quantity, location]);
const fitOf = (location, medicine) => one("select * from warehouse_location_fit($1, $2)", [location, medicine.id]);
const stockAt = async (location) =>
  (await one("select coalesce(sum(quantity), 0)::int q from warehouse_stock where storage_location_id = $1", [location])).q;

let WH, RACK, staff;
// Stock, capacities and codes before and after the sample measurements.
const SNAPSHOT = `
  select l.code, l.capacity_units, l.rack_id, coalesce(sum(s.quantity), 0)::int as units
  from storage_locations l left join warehouse_stock s on s.storage_location_id = l.id
  group by l.id order by l.code`;
let snapshotBefore, snapshotAfter;

before(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUBS);
  for (const file of fs.readdirSync(path.join(ROOT, "supabase/migrations")).sort()) await db.exec(read("supabase/migrations", file));
  for (const file of ["sample_warehouse.sql", "sample_pharmacy.sql"]) await db.exec(read("supabase/seed", file));
  WH = (await one("select id from warehouses where code = 'SAMPLE-CMB'")).id;
  staff = (await one("insert into auth.users (email) values ('dim@wh.test') returning id")).id;
  await linkLegacyRole(db, staff, "warehouse_staff");

  snapshotBefore = await all(SNAPSHOT);
  await db.exec(read("supabase/seed/sample_warehouse_dimensions.sql"));
  snapshotAfter = await all(SNAPSHOT);

  const zone = (await one("select id from warehouse_zones where warehouse_id = $1 and code = 'A'", [WH])).id;
  RACK = (await one("insert into warehouse_racks (zone_id, code) values ($1, 'DIM') returning id", [zone])).id;
});

describe("sample measurements", () => {
  test("all 78 sample locations get realistic measurements marked as demo", async () => {
    const rows = await all("select * from storage_location_overview where warehouse_id = $1 and rack_code <> 'DIM'", [WH]);
    assert.equal(rows.length, 78);
    for (const row of rows) {
      assert.equal(row.measurement_source, "demo", row.location_code);
      assert.equal(row.dimension_configuration_status, "configured");
      assert.ok(num(row.usable_length_cm) > 0 && num(row.usable_width_cm) > 0 && num(row.usable_height_cm) > num(row.clearance_cm));
      assert.ok(num(row.max_load_kg) >= 90 && num(row.max_load_kg) <= 300, `${row.location_code}: ${row.max_load_kg} kg`);
    }
    assert.equal(rows.reduce((total, row) => total + row.capacity_units, 0), 7920);
  });

  test("stock, capacities and codes are untouched and the existing stock fits", async () => {
    assert.deepEqual(snapshotAfter, snapshotBefore);
    const overview = await all("select * from warehouse_physical_overview($1)", [WH]);
    assert.ok(overview.length >= 78);
    assert.ok(overview.every((row) => row.stock_fits));
  });

  test("running the seed again never overwrites a manager's values", async () => {
    const { id } = await one("select id from storage_locations where code = 'A01-L1-P2'");
    await setShelf(id, [111, 77, 55, 123, 4], "verified");
    const medicine = await one("select id from medicines where name = 'Metformin'");
    await setCarton(medicine.id, [21, 16, 11, 1.3, false]);
    const select = "select code, usable_length_cm, usable_width_cm, usable_height_cm, max_load_kg, clearance_cm, measurement_source from storage_locations order by code";
    const before = await all(select);
    await db.exec(read("supabase/seed/sample_warehouse_dimensions.sql"));
    await db.exec(read("supabase/migrations", MIGRATION));
    assert.deepEqual(await all(select), before);
    assert.equal(num((await one("select carton_length_cm l from medicines where id = $1", [medicine.id])).l), 21);
  });
});

describe("profiles and presets", () => {
  test("the starting examples exist and are marked as examples", async () => {
    const profiles = await all("select profile_name, length_cm::float l, width_cm::float w, height_cm::float h, is_example from carton_dimension_profiles order by length_cm * width_cm * height_cm");
    assert.deepEqual(profiles.map((p) => [p.profile_name, p.l, p.w, p.h]), [
      ["Small", 20, 15, 10], ["Medium", 30, 20, 15], ["Large", 40, 30, 25], ["Cold Chain", 40, 30, 30], ["Extra Large", 60, 40, 35],
    ]);
    const presets = await all("select preset_name, length_cm::float l, width_cm::float w, height_cm::float h, max_load_kg::float kg, is_example from shelf_dimension_presets order by max_load_kg, length_cm");
    assert.deepEqual(presets.map((p) => [p.preset_name, p.l, p.w, p.h, p.kg]), [
      ["Small Shelf", 60, 40, 40, 50], ["Medium Shelf", 90, 60, 50, 100], ["Cold Storage Shelf", 100, 60, 50, 100],
      ["Large Shelf", 120, 80, 60, 150], ["Heavy-Duty Shelf", 150, 100, 80, 250],
    ]);
    assert.ok([...profiles, ...presets].every((row) => row.is_example));
  });

  test("editing a profile or preset changes no medicine or location", async () => {
    const profile = (await one("insert into carton_dimension_profiles (profile_name, length_cm, width_cm, height_cm, gross_weight_kg) values ('DIM custom', 25, 20, 15, 2) returning id")).id;
    const preset = (await one("insert into shelf_dimension_presets (preset_name, length_cm, width_cm, height_cm, max_load_kg) values ('DIM shelf', 100, 50, 40, 80) returning id")).id;
    const medicine = await newMedicine();
    await setCarton(medicine.id, [25, 20, 15, 2, false], profile);
    const location = await newLocation();
    await setShelf(location, [100, 50, 40, 80, 0], "preset", preset);

    await db.query("update carton_dimension_profiles set length_cm = 99 where id = $1", [profile]);
    await db.query("update shelf_dimension_presets set length_cm = 199, is_active = false where id = $1", [preset]);
    const m = await one("select carton_profile_id, carton_length_cm::float l from medicines where id = $1", [medicine.id]);
    assert.deepEqual(m, { carton_profile_id: profile, l: 25 });
    const l = await one("select shelf_preset_id, usable_length_cm::float l from storage_locations where id = $1", [location]);
    assert.deepEqual(l, { shelf_preset_id: preset, l: 100 });
  });

  test("half-filled or impossible measurements are refused", async () => {
    const location = await newLocation();
    await rejects(setShelf(location, [100, null, 40, 80, 0]), /measurements_check/);
    await rejects(setShelf(location, [100, -5, 40, 80, 0]), /measurements_check/);
    await rejects(setShelf(location, [100, 50, 40, 80, 40]), /measurements_check/);
    const medicine = await newMedicine();
    await rejects(setCarton(medicine.id, [20, 15, 10, null, false]), /carton_check/);
    await rejects(setCarton(medicine.id, [20, 15, 10, 0, false]), /carton_check/);
  });
});

describe("physical fit", () => {
  test("the database agrees with the cases shared with the Python service", async () => {
    const carton = (name) => (name ? FIXTURE.cartons[name] : null);
    for (const item of FIXTURE.cases) {
      const location = await newLocation(item.shelf ? FIXTURE.shelves[item.shelf] : null);
      const target = await newMedicine(carton(item.carton));
      for (const [quantity, name] of item.stock) {
        const held = await newMedicine(carton(name));
        // Written directly: some cases hold more than would be accepted.
        await db.query("insert into warehouse_stock (batch_id, storage_location_id, quantity) values ($1, $2, $3)", [held.batch, location, quantity]);
      }
      const fit = await fitOf(location, target);
      const got = {
        missing: fit.missing, stockFits: fit.stock_fits, usedLengthCm: num(fit.used_length_cm), loadKg: num(fit.load_kg),
        fitsEmpty: fit.fits_empty, fitsNoClearance: fit.fits_no_clearance, spaceRemaining: fit.space_remaining, loadRemaining: fit.load_remaining,
      };
      for (const [key, expected] of Object.entries(item.expect)) assert.deepEqual(got[key], expected, `${item.name}: ${key}`);
      await db.query("delete from warehouse_stock where storage_location_id = $1", [location]);
    }
  });
});

describe("stock movements check the physical fit", () => {
  test("cartons that fit are accepted, also after rotation", async () => {
    const small = await newMedicine(SMALL);
    const shelf = await newLocation(LARGE_SHELF);
    await receive(small, 100, shelf);
    assert.equal(await stockAt(shelf), 100);
    const rod = await newMedicine([10, 10, 80, 1, false]);
    const low = await newLocation([90, 60, 20, 100, 0]);
    await receive(rod, 5, low);
    assert.equal(await stockAt(low), 5);
  });

  test("an upright-only carton is not turned on its side", async () => {
    const upright = await newMedicine([10, 10, 80, 1, true]);
    const low = await newLocation([90, 60, 20, 100, 0]);
    await rejects(receive(upright, 1, low), /do not fit location .* in any permitted orientation/);
  });

  test("the clearance must stay free", async () => {
    const box = await newMedicine([60, 40, 36, 5, true]);
    await rejects(receive(box, 1, await newLocation([60, 40, 40, 100, 5])), /only without its required clearance/);
    await receive(box, 1, await newLocation([60, 40, 40, 100, 4]));
  });

  test("shelf space, load limit and units each stop a put-away", async () => {
    const small = await newMedicine(SMALL);
    const tight = await newLocation([40, 30, 20, 100, 0]);
    await rejects(receive(small, 9, tight), /shelf space for 8 more/);
    await rejects(receive(small, 41, await newLocation([120, 80, 60, 48, 0])), /carry the weight of 40 more/);
    await rejects(receive(small, 11, await newLocation(LARGE_SHELF, { capacity: 10 })), /space for 10/);
    await receive(small, 8, tight);
  });

  test("stock already there takes space and weight", async () => {
    const small = await newMedicine(SMALL);
    const big = await newMedicine([60, 40, 35, 18, false]);
    const shelf = await newLocation([120, 40, 40, 100, 0]);
    await receive(big, 2, shelf);
    assert.equal((await fitOf(shelf, small)).space_remaining, 0);
    await rejects(receive(small, 1, shelf), /shelf space for 0 more/);
    await rejects(receive(big, 1, shelf), /shelf space for 0 more/);
  });

  test("missing measurements: allowed but never called checked; refused when strict", async () => {
    const small = await newMedicine(SMALL);
    const unmeasured = await newMedicine();
    const plain = await newLocation();
    const shelf = await newLocation(LARGE_SHELF);
    await receive(small, 5, plain);
    await receive(unmeasured, 5, shelf);
    assert.deepEqual((await fitOf(plain, small)).missing, ["location"]);
    assert.deepEqual((await fitOf(shelf, small)).missing, ["stock"]);
    assert.equal((await fitOf(plain, small)).stock_fits, null);

    await db.query("update warehouses set physical_validation = 'strict' where id = $1", [WH]);
    try {
      await rejects(receive(small, 1, plain), /cannot be physically checked .*the shelf/);
      await rejects(receive(unmeasured, 1, await newLocation(LARGE_SHELF)), /cannot be physically checked .*cartons of/);
      await rejects(receive(small, 1, shelf), /cannot be physically checked .*other stock/);
      await receive(small, 1, await newLocation(LARGE_SHELF));
    } finally {
      await db.query("update warehouses set physical_validation = 'standard' where id = $1", [WH]);
    }
  });

  test("storage condition, secure zones and quarantine still come first", async () => {
    const shelf = await newLocation(LARGE_SHELF);
    await rejects(receive(await newMedicine(SMALL, { condition: "refrigerated" }), 1, shelf), /needs refrigerated storage/);
    await rejects(receive(await newMedicine(SMALL, { controlled: true }), 1, shelf), /secure/);
    const { id: quarantine } = await one("select id from storage_locations where code = 'Q01-L1-P2'");
    await rejects(receive(await newMedicine(SMALL), 1, quarantine), /quarantine/i);
  });

  test("transfers are checked at the destination and always allowed out", async () => {
    const small = await newMedicine(SMALL);
    const from = await newLocation(LARGE_SHELF);
    const to = await newLocation([20, 15, 20, 100, 0]);
    await receive(small, 10, from);
    const transfer = (quantity) => one("select * from record_inventory_movement($1, 'transfer', $2, $3, $4)", [small.batch, quantity, from, to]);
    await rejects(transfer(3), /shelf space for 2 more/);
    await transfer(2);
    await one("select * from record_inventory_movement($1, 'dispatch', 2, $2)", [small.batch, to]);
    assert.deepEqual([await stockAt(from), await stockAt(to)], [8, 0]);
  });
});

describe("changing measurements", () => {
  test("a location cannot be made too small or too weak for its stock", async () => {
    const small = await newMedicine(SMALL);
    const shelf = await newLocation(LARGE_SHELF);
    await receive(small, 100, shelf);
    await rejects(setShelf(shelf, [40, 30, 20, 150, 0]), /already stored at location .* would not fit/);
    await rejects(setShelf(shelf, [120, 80, 60, 100, 5]), /already holds 120 kg; the load limit cannot be 100 kg/);
    assert.equal(num((await one("select usable_length_cm l from storage_locations where id = $1", [shelf])).l), 120);
    await setShelf(shelf, [110, 80, 60, 130, 5], "verified");
    assert.equal((await one("select measurement_source s from storage_locations where id = $1", [shelf])).s, "verified");
  });

  test("a carton cannot grow beyond the shelves its stock is on", async () => {
    const medicine = await newMedicine(SMALL);
    const shelf = await newLocation(LARGE_SHELF);
    await receive(medicine, 100, shelf);
    const { code } = await one("select code from storage_locations where id = $1", [shelf]);
    await rejects(setCarton(medicine.id, [40, 30, 25, 1.2, false]), new RegExp(`would not fit where it is stored now .*${code}`));
    await setCarton(medicine.id, [20, 15, 11, 1.2, false]);
  });

  test("changed cartons and shelves change what fits", async () => {
    const medicine = await newMedicine(SMALL);
    const shelf = await newLocation(LARGE_SHELF);
    assert.equal((await fitOf(shelf, medicine)).space_remaining, 160);
    await setCarton(medicine.id, [40, 30, 25, 9, false]);
    const larger = (await fitOf(shelf, medicine)).space_remaining;
    assert.ok(larger < 160);
    await setShelf(shelf, [150, 100, 80, 250, 5]);
    assert.ok((await fitOf(shelf, medicine)).space_remaining > larger);
  });

  test("both changes are in the audit log with the old and new values", async () => {
    const medicine = await newMedicine(SMALL);
    await setCarton(medicine.id, [30, 20, 15, 3.5, true]);
    const carton = await one("select * from audit_logs where entity_id = $1 and action = 'medicine.carton_updated' order by created_at desc limit 1", [medicine.id]);
    assert.equal(carton.details.before.lengthCm, 20);
    assert.equal(carton.details.after.lengthCm, 30);
    assert.deepEqual([carton.actor_id, carton.actor_role, carton.module], [staff, "warehouse_manager", "warehouse"]);
    const location = await newLocation(LARGE_SHELF);
    const shelf = await one("select * from audit_logs where entity_id = $1 and action = 'location.measurements_updated'", [location]);
    assert.equal(shelf.details.after.maxLoadKg, 150);
    assert.ok(shelf.organization_id);
  });
});

describe("access", () => {
  test("signed-in staff read profiles and presets but change nothing directly", async () => {
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [staff]);
    try {
      assert.ok((await all("select id from carton_dimension_profiles")).length >= 5);
      assert.ok((await all("select id from shelf_dimension_presets")).length >= 5);
      await rejects(db.query("update carton_dimension_profiles set length_cm = 1"), /permission denied/);
      await rejects(db.query("insert into shelf_dimension_presets (preset_name, length_cm, width_cm, height_cm, max_load_kg) values ('x', 1, 1, 1, 1)"), /permission denied/);
      await rejects(db.query("select * from warehouse_physical_overview($1)", [WH]), /permission denied/);
      await rejects(db.query("select * from warehouse_set_location_measurements(gen_random_uuid(), 1, 1, 1, 1, 0, 'custom')"), /permission denied/);
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub', '', false)");
    }
  });
});
