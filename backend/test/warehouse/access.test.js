// Role permissions of the warehouse API over HTTP, with a fake Supabase
// client: who may read, operate and configure the warehouse. Access comes from
// user_access() (organization membership), see test/support/access.js.
process.env.SUPABASE_URL ??= "http://localhost:54321";
process.env.SUPABASE_SECRET_KEY ??= "test-key";

const { after, before, describe, test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const supabase = require("../../src/config/supabase");
const { installFakeSupabase, filterValue } = require("../cold-chain/fake-supabase");
const { medicinesRouter, warehouseRouter } = require("../../src/warehouse");
const { assignmentFor } = require("../../src/warehouse/routes/staff");
const { accessFor, IDS } = require("../support/access");

const W = IDS.warehouse;
const OTHER_WAREHOUSE = "99999999-9999-4999-8999-999999999999";

// token -> user_access(); the fake getClaims() returns the user id as subject.
const ACCESS = {
  admin: accessFor("main_admin", { userId: "u-admin" }),
  manager: accessFor("warehouse_manager", { userId: "u-whm" }),
  warehouse: accessFor("warehouse_staff", { userId: "u-wh" }),
  pharmacy: accessFor("pharmacy_staff", { userId: "u-ph" }),
  user: accessFor("user", { userId: "u-user" }),
  inactiveWarehouse: accessFor("warehouse_staff", { userId: "u-off", state: "inactive" }),
  otherWarehouse: accessFor("warehouse_staff", { userId: "u-wh2", warehouseId: OTHER_WAREHOUSE }),
  inspecting: accessFor("main_admin", { userId: "u-inspect", inspecting: "warehouse" }),
};
const byId = new Map(Object.values(ACCESS).map((a) => [a.userId, a]));

supabase.auth.getClaims = async (token) => {
  const access = ACCESS[token];
  return access ? { data: { claims: { sub: access.userId } }, error: null } : { data: null, error: new Error("bad token") };
};
installFakeSupabase(supabase, (query) => {
  if (query.table === "rpc:user_access") return { data: byId.get(query.args.p_user) ?? null, error: null };
  // Every order, return and storage location in this fake belongs to warehouse W.
  if (["rpc:location_warehouse", "rpc:zone_warehouse", "rpc:rack_warehouse"].includes(query.table)) return { data: W, error: null };
  if (query.table === "purchase_orders" && query.single) return { data: { warehouse_id: W }, error: null };
  // Every other query: an empty result.
  return { data: query.single ? null : [], error: null };
});

let server;
let base;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/medicines", medicinesRouter);
  app.use("/api/warehouse", warehouseRouter);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

async function call(path, { token, method = "GET", body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const ORDER = "11111111-1111-4111-8111-111111111111";

describe("warehouse API access by role", () => {
  test("requests without a valid session are rejected", async () => {
    assert.equal((await call("/warehouse/inventory")).status, 401);
    assert.equal((await call("/warehouse/inventory", { token: "forged" })).status, 401);
  });

  test("pharmacy staff, the Main Admin, accounts without an organization and inactive accounts cannot use warehouse operations", async () => {
    for (const token of ["pharmacy", "admin", "user", "inactiveWarehouse"]) {
      for (const [path, method] of [
        ["/warehouse/inventory", "GET"],
        ["/warehouse/orders", "GET"],
        [`/warehouse/orders/${ORDER}/allocate`, "POST"],
        ["/warehouse/movements", "POST"],
      ]) {
        const { status, body } = await call(path, { token, method, body: method === "POST" ? {} : undefined });
        assert.equal(status, 403, `${token} ${method} ${path}`);
        const expected = { inactiveWarehouse: /inactive/, user: /does not belong to an organization/ }[token] ?? /role does not allow/;
        assert.match(body.error, expected);
      }
    }
  });

  test("warehouse staff and managers can use warehouse operations", async () => {
    for (const token of ["warehouse", "manager"]) {
      const { status } = await call("/warehouse/orders", { token });
      assert.equal(status, 200, token);
    }
  });

  test("another warehouse's orders and ids are answered 404", async () => {
    assert.equal((await call(`/warehouse/orders/${ORDER}`, { token: "otherWarehouse" })).status, 404);
    assert.equal((await call(`/warehouse/inventory?warehouseId=${W}`, { token: "otherWarehouse" })).status, 404);
    const move = { batchId: ORDER, movementType: "transfer", quantity: 1, fromLocationId: ORDER, toLocationId: ORDER };
    assert.equal((await call("/warehouse/movements", { token: "otherWarehouse", method: "POST", body: move })).status, 404);
  });

  test("configuration and stock corrections are manager-only", async () => {
    const zone = { warehouseId: W, code: "Z", name: "Zone" };
    assert.equal((await call("/warehouse/storage/zones", { token: "warehouse", method: "POST", body: zone })).status, 403);
    assert.equal((await call(`/warehouse/warehouses/${ORDER}`, { token: "warehouse", method: "PATCH", body: { name: "x" } })).status, 403);
    assert.equal((await call(`/warehouse/batches/${ORDER}`, { token: "warehouse", method: "PATCH", body: { status: "recalled" } })).status, 403);
    const disposal = {
      batchId: ORDER, movementType: "disposal", quantity: 1, fromLocationId: ORDER, notes: "expired stock",
    };
    const denied = await call("/warehouse/movements", { token: "warehouse", method: "POST", body: disposal });
    assert.equal(denied.status, 403);
    assert.match(denied.body.error, /Only a warehouse manager can record a disposal/);
    const zoneByManager = await call("/warehouse/storage/zones", { token: "manager", method: "POST", body: zone });
    assert.notEqual(zoneByManager.status, 403);
  });

  test("the medicine catalogue is readable by approved accounts, written by warehouse managers and the Main Admin", async () => {
    assert.equal((await call("/medicines", { token: "pharmacy" })).status, 200);
    assert.equal((await call("/medicines", { token: "admin" })).status, 200);
    assert.equal((await call("/medicines", { token: "user" })).status, 403);
    assert.equal((await call("/medicines", { token: "pharmacy", method: "POST", body: { name: "X" } })).status, 403);
    assert.equal((await call("/medicines", { token: "warehouse", method: "POST", body: { name: "X" } })).status, 403);
    assert.notEqual((await call("/medicines", { token: "manager", method: "POST", body: { name: "X" } })).status, 403);
    assert.notEqual((await call("/medicines", { token: "admin", method: "POST", body: { name: "X" } })).status, 403);
  });

  test("the Main Admin inspecting the warehouse reads its records only, and changes nothing", async () => {
    assert.equal((await call("/warehouse/orders", { token: "inspecting" })).status, 200);
    assert.equal((await call(`/warehouse/inventory?warehouseId=${OTHER_WAREHOUSE}`, { token: "inspecting" })).status, 404);
    const zone = { warehouseId: W, code: "Z9", name: "Zone 9", storageType: "ambient" };
    const { status, body } = await call("/warehouse/storage/zones", { token: "inspecting", method: "POST", body: zone });
    assert.equal(status, 403);
    assert.match(body.error, /read-only/);
    assert.equal((await call("/warehouse/qr/resolve", { token: "inspecting", method: "POST", body: { payload: "x" } })).status, 403);
  });

  test("the legacy staff list is closed: members are managed by organization managers", async () => {
    for (const token of ["warehouse", "manager", "pharmacy", "user", "admin"]) {
      assert.equal((await call("/warehouse/staff", { token })).status, 403, token);
    }
  });

  test("only pharmacy staff get a pharmacy; warehouse staff need a warehouse", () => {
    const P = "11111111-1111-4111-8111-111111111111";
    const W = "22222222-2222-4222-8222-222222222222";
    assert.deepEqual(assignmentFor({ role: "pharmacy_staff", pharmacyId: P, warehouseId: W }), { pharmacy_id: P, warehouse_id: null });
    assert.deepEqual(assignmentFor({ role: "warehouse_staff", pharmacyId: P, warehouseId: W }), { pharmacy_id: null, warehouse_id: W });
    assert.deepEqual(assignmentFor({ role: "admin", pharmacyId: P, warehouseId: W }), { pharmacy_id: null, warehouse_id: W });
    assert.deepEqual(assignmentFor({ role: "admin", pharmacyId: P }), { pharmacy_id: null, warehouse_id: null });
    assert.deepEqual(assignmentFor({ role: "user", pharmacyId: P, warehouseId: W }), { pharmacy_id: null, warehouse_id: null });
    assert.throws(() => assignmentFor({ role: "pharmacy_staff", warehouseId: W }), (e) => Boolean(e.details.fields.pharmacyId));
    assert.throws(() => assignmentFor({ role: "warehouse_staff", pharmacyId: P }), (e) => Boolean(e.details.fields.warehouseId));
  });

  test("invalid input is rejected before anything is written", async () => {
    const { status, body } = await call(`/warehouse/orders/${ORDER}/allocate`, {
      token: "warehouse", method: "POST", body: { items: [{ orderItemId: "nope", quantity: -1 }] },
    });
    assert.equal(status, 400);
    assert.ok(body.details.fields.orderItemId && body.details.fields.quantity);
    const decline = await call(`/warehouse/orders/${ORDER}/decline`, { token: "warehouse", method: "POST", body: {} });
    assert.equal(decline.status, 400);
  });
});
