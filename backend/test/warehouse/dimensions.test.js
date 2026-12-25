// HTTP tests for physical dimensions with a fake Supabase client: how values
// are taken from profiles and presets, who may change them, the confirmation
// before stock is affected, and what the Python service is sent.
process.env.SUPABASE_URL ??= "http://localhost:54321";
process.env.SUPABASE_SECRET_KEY ??= "test-key";
process.env.SPATIAL_SERVICE_URL = "http://spatial.test";

const { after, before, beforeEach, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const supabase = require("../../src/config/supabase");
const { installFakeSupabase, filterValue } = require("../cold-chain/fake-supabase");
const { accessFor, IDS } = require("../support/access");
const { medicinesRouter, warehouseRouter } = require("../../src/warehouse");

const W = IDS.warehouse;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [PROFILE, OLD_PROFILE, PRESET, MEDICINE, OTHER_MEDICINE, LOCATION, PLAIN_LOCATION] = [1, 2, 3, 4, 5, 6, 7].map(id);

const ACCESS = {
  manager: accessFor("warehouse_manager", { userId: "u-whm" }),
  warehouse: accessFor("warehouse_staff", { userId: "u-wh" }),
  pharmacy: accessFor("pharmacy_staff", { userId: "u-ph" }),
};
const byId = new Map(Object.values(ACCESS).map((a) => [a.userId, a]));

// numeric columns arrive as numbers from PostgREST.
const profileRow = (over) => ({
  id: PROFILE, profile_name: "Small", length_cm: 20, width_cm: 15, height_cm: 10, gross_weight_kg: 1.2,
  orientation_restriction: "upright_only", packaging_category: "standard", description: null, is_example: true, is_active: true, ...over,
});
const presetRow = {
  id: PRESET, preset_name: "Large Shelf", length_cm: 120, width_cm: 80, height_cm: 60, max_load_kg: 150, clearance_cm: 5,
  storage_category: "general", description: null, is_example: true, is_active: true,
};
const medicineRow = (over) => ({
  id: MEDICINE, name: "Paracetamol", strength: "500 mg", unit: "carton", storage_condition: "ambient", is_controlled: false, is_active: true,
  carton_profile_id: null, carton_length_cm: null, carton_width_cm: null, carton_height_cm: null, carton_weight_kg: null, upright_only: false, ...over,
});
const locationRow = (over) => ({
  storage_location_id: LOCATION, location_code: "A01-L1-P1", level: 1, accessibility: "high", capacity_units: 120, occupied_units: 0,
  available_units: 120, batch_count: 0, is_active: true, rack_id: id(20), rack_code: "A01", distance_to_dispatch_m: 5, zone_id: id(21),
  zone_code: "A", zone_name: "Ambient", zone_type: "storage", storage_condition: "ambient", is_secure: false, warehouse_id: W,
  warehouse_code: "W", warehouse_name: "Warehouse", shelf_preset_id: PRESET, usable_length_cm: 120, usable_width_cm: 80, usable_height_cm: 60,
  max_load_kg: 150, clearance_cm: 5, measurement_source: "demo", ...over,
});

let state;
let log;
beforeEach(() => {
  state = { medicine: medicineRow(), location: locationRow(), stock: [], validation: "standard", overview: { data: [], error: null } };
  log.length = 0;
});

supabase.auth.getClaims = async (token) =>
  ACCESS[token] ? { data: { claims: { sub: ACCESS[token].userId } }, error: null } : { data: null, error: new Error("bad token") };
log = installFakeSupabase(supabase, (query) => {
  const ok = (data) => ({ data, error: null });
  const wanted = filterValue(query, "eq", "id");
  switch (query.table) {
    case "rpc:user_access": return ok(byId.get(query.args.p_user) ?? null);
    case "rpc:location_warehouse": case "rpc:rack_warehouse": return ok(W);
    case "rpc:warehouse_physical_overview": return state.overview;
    case "carton_dimension_profiles": {
      if (query.op !== "select") return ok(profileRow({ ...query.payload, id: wanted ?? PROFILE }));
      const rows = [profileRow({ id: OLD_PROFILE, profile_name: "Old", is_active: false, is_example: false }), profileRow()];
      return ok(query.single ? rows.find((r) => r.id === wanted) ?? null : rows);
    }
    case "shelf_dimension_presets":
      if (query.op !== "select") return ok({ ...presetRow, ...query.payload });
      return ok(query.single ? (wanted === PRESET ? presetRow : null) : [presetRow]);
    case "medicines":
      if (query.op !== "select") return ok({ ...state.medicine, ...query.payload });
      return ok(query.single ? state.medicine : [state.medicine, medicineRow({ id: OTHER_MEDICINE, name: "Unmeasured" })]);
    case "storage_locations": return ok({ id: LOCATION });
    case "storage_location_overview":
      return ok(query.single ? state.location : [state.location, locationRow({ storage_location_id: PLAIN_LOCATION, location_code: "A01-L1-P2", usable_length_cm: null, measurement_source: null })]);
    case "warehouse_stock_overview": return ok(state.stock);
    case "warehouses": {
      const row = { id: W, code: "W", name: "Warehouse", near_expiry_days: 90, critical_expiry_days: 30, is_active: true, physical_validation: state.validation, ...query.payload };
      return ok(query.single ? row : [row]);
    }
    case "warehouse_zones": return ok([{ id: id(21), warehouse_id: W, code: "A", name: "Ambient", zone_type: "storage", storage_condition: "ambient" }]);
    case "warehouse_racks": return ok([{ id: id(20), zone_id: id(21), code: "A01", distance_to_dispatch_m: 5 }]);
    default: return ok(query.single ? null : []);
  }
});

let server, base, sentToPython;
const realFetch = globalThis.fetch;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/medicines", medicinesRouter);
  app.use("/api/warehouse", warehouseRouter);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith("http://spatial.test")) return realFetch(url, options);
    sentToPython = JSON.parse(options.body);
    return new Response(JSON.stringify({ recommended: null, alternatives: [] }), { status: 200, headers: { "content-type": "application/json" } });
  };
});
after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

async function call(method, path, body, token = "manager") {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const queries = (table, op) => log.filter((q) => q.table === table && q.op === op);
const rpcArgs = (name) => log.find((q) => q.table === `rpc:${name}`)?.args;
const audits = () => queries("audit_logs", "insert").map((q) => q.payload);

describe("carton profiles and shelf presets", () => {
  test("any staff may read them, only managers may change them", async () => {
    const list = await call("GET", "/medicines/carton-profiles", undefined, "warehouse");
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.profiles.map((p) => p.name), ["Small", "Old"]);
    assert.equal((await call("GET", "/warehouse/storage/presets", undefined, "warehouse")).body.presets[0].maxLoadKg, 150);
    const values = { name: "X", lengthCm: 20, widthCm: 10, heightCm: 10, weightKg: 1, maxLoadKg: 50 };
    for (const token of ["warehouse", "pharmacy"]) {
      assert.equal((await call("POST", "/medicines/carton-profiles", values, token)).status, 403);
      assert.equal((await call("POST", "/warehouse/storage/presets", values, token)).status, 403);
      assert.equal((await call("PUT", `/medicines/${MEDICINE}/carton`, { cartonProfileId: PROFILE }, token)).status, 403);
      assert.equal((await call("PUT", `/warehouse/storage/locations/${LOCATION}/measurements`, { shelfPresetId: PRESET }, token)).status, 403);
    }
  });

  test("a custom profile can be created, edited and deactivated, with an audit record", async () => {
    const created = await call("POST", "/medicines/carton-profiles", { name: "Vials", lengthCm: "25.5", widthCm: 20, heightCm: 15, weightKg: 2, packagingCategory: "fragile" });
    assert.equal(created.status, 201);
    assert.equal(created.body.profile.lengthCm, 25.5);
    const edited = await call("PATCH", `/medicines/carton-profiles/${PROFILE}`, { heightCm: 12, isActive: false });
    assert.deepEqual([edited.body.profile.heightCm, edited.body.profile.isActive], [12, false]);
    assert.deepEqual(audits().map((a) => a.action), ["carton_profile.created", "carton_profile.updated"]);
    assert.equal(audits()[1].details.before.heightCm, 10);
    // No medicine was touched.
    assert.equal(queries("medicines", "update").length, 0);
  });

  test("impossible sizes are refused", async () => {
    const zero = await call("POST", "/medicines/carton-profiles", { name: "X", lengthCm: 0, widthCm: 10, heightCm: 10, weightKg: -1 });
    assert.equal(zero.status, 400);
    assert.deepEqual(Object.keys(zero.body.details.fields), ["lengthCm", "weightKg"]);
    const clearance = await call("PATCH", `/warehouse/storage/presets/${PRESET}`, { clearanceCm: 60 });
    assert.match(clearance.body.details.fields.clearanceCm, /smaller than the height/);
  });
});

describe("a medicine's carton", () => {
  const put = (body) => call("PUT", `/medicines/${MEDICINE}/carton`, body);

  test("choosing a profile copies its values", async () => {
    assert.equal((await put({ cartonProfileId: PROFILE })).status, 200);
    const args = rpcArgs("warehouse_set_medicine_carton");
    assert.deepEqual(
      [args.p_profile_id, args.p_length_cm, args.p_width_cm, args.p_height_cm, args.p_weight_kg, args.p_upright_only, args.p_warehouse_id],
      [PROFILE, 20, 15, 10, 1.2, true, W]
    );
  });

  test("the medicine's own values win over the profile's", async () => {
    await put({ cartonProfileId: PROFILE, cartonHeightCm: "12.5", uprightOnly: false });
    const args = rpcArgs("warehouse_set_medicine_carton");
    assert.deepEqual([args.p_length_cm, args.p_height_cm, args.p_upright_only, args.p_profile_id], [20, 12.5, false, PROFILE]);
  });

  test("editing one value keeps the others", async () => {
    state.medicine = medicineRow({ carton_profile_id: PROFILE, carton_length_cm: 21, carton_width_cm: 16, carton_height_cm: 11, carton_weight_kg: 1.3, upright_only: true });
    await put({ cartonWeightKg: 1.5 });
    const args = rpcArgs("warehouse_set_medicine_carton");
    assert.deepEqual([args.p_length_cm, args.p_weight_kg, args.p_upright_only, args.p_profile_id], [21, 1.5, true, PROFILE]);
  });

  test("incomplete, inactive and empty requests are refused", async () => {
    assert.deepEqual(Object.keys((await put({ cartonLengthCm: 20 })).body.details.fields), ["cartonWidthCm"]);
    assert.match((await put({ cartonProfileId: OLD_PROFILE })).body.details.fields.cartonProfileId, /inactive/);
    assert.equal((await put({})).status, 400);
    assert.equal(rpcArgs("warehouse_set_medicine_carton"), undefined);
  });

  test("a medicine in stock needs a confirmation", async () => {
    state.stock = [{ stock_id: id(30) }];
    const refused = await put({ cartonProfileId: PROFILE });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.details.needsConfirmation, true);
    assert.equal((await put({ cartonProfileId: PROFILE, confirmed: true })).status, 200);
  });

  test("registering a medicine stores the carton with it", async () => {
    const created = await call("POST", "/medicines", { name: "New", cartonProfileId: PROFILE, cartonWeightKg: 2 });
    assert.equal(created.status, 201);
    assert.deepEqual(created.body.medicine.carton, { profileId: PROFILE, lengthCm: 20, widthCm: 15, heightCm: 10, weightKg: 2, uprightOnly: true });
    // Still optional.
    assert.equal((await call("POST", "/medicines", { name: "Plain" })).body.medicine.carton, null);
  });
});

describe("a location's shelf", () => {
  const put = (body) => call("PUT", `/warehouse/storage/locations/${LOCATION}/measurements`, body);
  const args = () => rpcArgs("warehouse_set_location_measurements");

  test("a preset is recorded as a preset, not as a measurement", async () => {
    await put({ shelfPresetId: PRESET });
    assert.deepEqual([args().p_length_cm, args().p_max_load_kg, args().p_clearance_cm, args().p_source, args().p_preset_id], [120, 150, 5, "preset", PRESET]);
  });

  test("changed or typed values are custom, and only `verified` makes them verified", async () => {
    await put({ shelfPresetId: PRESET, maxLoadKg: 140 });
    assert.deepEqual([args().p_max_load_kg, args().p_source], [140, "custom"]);
    log.length = 0;
    await put({ shelfPresetId: null, usableLengthCm: 100, usableWidthCm: 50, usableHeightCm: 40, maxLoadKg: 80, clearanceCm: 0 });
    assert.deepEqual([args().p_length_cm, args().p_source, args().p_preset_id], [100, "custom", null]);
    log.length = 0;
    await put({ verified: true });
    assert.deepEqual([args().p_length_cm, args().p_source], [120, "verified"]);
  });

  test("a single value can be changed", async () => {
    await put({ usableHeightCm: 55 });
    assert.deepEqual([args().p_length_cm, args().p_height_cm, args().p_source], [120, 55, "custom"]);
  });

  test("a location with stock needs a confirmation", async () => {
    state.location = locationRow({ occupied_units: 12 });
    const refused = await put({ usableHeightCm: 55 });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /holds 12 unit/);
    assert.equal(args(), undefined);
    assert.equal((await put({ usableHeightCm: 55, confirmed: true })).status, 200);
  });

  test("a new location may be measured, or left without measurements", async () => {
    const location = { rackId: id(20), code: "A01-L9-P1", capacityUnits: 100 };
    await call("POST", "/warehouse/storage/locations", { ...location, shelfPresetId: PRESET });
    await call("POST", "/warehouse/storage/locations", location);
    const [measured, plain] = queries("storage_locations", "insert").map((q) => q.payload);
    assert.deepEqual([measured.usable_length_cm, measured.measurement_source], [120, "preset"]);
    assert.equal("usable_length_cm" in plain, false);
    const partial = await call("POST", "/warehouse/storage/locations", { ...location, usableLengthCm: 100 });
    assert.equal(partial.status, 400);
  });

  test("storage pages show the physical state, also before the migration is applied", async () => {
    state.overview.data = [{ storage_location_id: LOCATION, missing: [], stock_fits: true, used_length_cm: 30, load_kg: 45, remaining: [{ medicineId: MEDICINE, remainingUnits: 88 }] }];
    const cells = async () => (await call("GET", "/warehouse/storage")).body.warehouses[0].zones[0].racks[0].locations;
    const [measured, plain] = await cells();
    assert.deepEqual(measured.physical, { status: "validated", missing: [], loadKg: 45, loadPct: 30, spacePct: 25, freeLengthCm: 90, remaining: [{ medicineId: MEDICINE, remainingUnits: 88 }] });
    assert.equal(plain.physical.status, "not_configured");
    const detail = await call("GET", `/warehouse/storage/locations/${LOCATION}`);
    assert.equal(detail.body.location.physical.loadPct, 30);
    state.overview = { data: null, error: { code: "PGRST202", message: "missing" } };
    assert.equal((await cells()).length, 2);
  });
});

describe("recommendations", () => {
  test("the service gets the stored sizes; staff send none", async () => {
    state.medicine = medicineRow({ carton_length_cm: 20, carton_width_cm: 15, carton_height_cm: 10, carton_weight_kg: 1.2, upright_only: true });
    const held = { zone_type: "storage", storage_location_id: LOCATION, warehouse_id: W, rack_id: id(20), expiry_date: "2030-01-01" };
    state.stock = [
      { ...held, stock_id: id(31), batch_id: id(41), medicine_id: MEDICINE, quantity: 7 },
      { ...held, stock_id: id(32), batch_id: id(42), medicine_id: OTHER_MEDICINE, quantity: 3 },
    ];
    const request = { warehouseId: W, quantity: 10, medicineId: MEDICINE, expiryDate: "2030-01-01" };
    assert.equal((await call("POST", "/warehouse/spatial/recommend", request, "warehouse")).status, 200);
    assert.equal(sentToPython.requireMeasurements, false);
    assert.deepEqual([sentToPython.batch.carton.lengthCm, sentToPython.batch.carton.uprightOnly], [20, true]);
    const [measured, plain] = sentToPython.locations;
    assert.deepEqual([measured.shelf.lengthCm, measured.shelf.clearanceCm], [120, 5]);
    assert.deepEqual(measured.stored.map((s) => [s.quantity, s.carton?.weightKg ?? null]), [[7, 1.2], [3, null]]);
    assert.equal(plain.shelf, null);

    state.validation = "strict";
    await call("POST", "/warehouse/spatial/recommend", request, "warehouse");
    assert.equal(sentToPython.requireMeasurements, true);
  });

  test("the physical check setting is a manager's, and audited", async () => {
    const strict = await call("PATCH", `/warehouse/warehouses/${W}`, { physicalValidation: "strict" });
    assert.equal(strict.body.warehouse.physicalValidation, "strict");
    assert.equal(audits()[0].action, "warehouse.physical_validation_updated");
    assert.equal((await call("PATCH", `/warehouse/warehouses/${W}`, { physicalValidation: "off" })).status, 400);
    assert.equal((await call("PATCH", `/warehouse/warehouses/${W}`, { physicalValidation: "strict" }, "warehouse")).status, 403);
  });
});
