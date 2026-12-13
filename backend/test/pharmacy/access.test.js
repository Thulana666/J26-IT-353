// Role checks, pharmacy visibility and request validation of the pharmacy API.
process.env.SUPABASE_URL ??= "http://localhost:54321";
process.env.SUPABASE_SECRET_KEY ??= "test-key";

const test = require("node:test");
const assert = require("node:assert/strict");
const { requireRole, requireWarehouseStaff, visiblePharmacyIds, assertCanSee } = require("../../src/pharmacy/auth");
const { toUser } = require("../../src/platform/identity");
const { accessFor, IDS } = require("../support/access");
const { parse, z, int, id, text } = require("../../src/pharmacy/validation");
const { HttpError } = require("../../src/pharmacy/errors");

const PH1 = "11111111-1111-4111-8111-111111111111";
const PH2 = "22222222-2222-4222-8222-222222222222";

// req.user as the backend builds it from user_access().
const user = (role, options = {}, extra = {}) => ({ ...toUser(accessFor(role, { pharmacyId: PH1, ...options })), ...extra });

const passes = (middleware, req) => {
  let called = false;
  middleware(req, {}, () => (called = true));
  return called;
};

test("requireRole lets listed roles through; the Main Admin has no pharmacy access; inactive and unapproved accounts are refused", () => {
  const pharmacyOnly = requireRole("pharmacy_staff");
  assert.equal(passes(pharmacyOnly, { user: user("pharmacy_staff") }), true);
  assert.equal(passes(pharmacyOnly, { user: user("pharmacy_manager") }), true);
  assert.throws(() => passes(pharmacyOnly, { user: user("main_admin") }), (e) => e.status === 403);
  assert.throws(() => passes(pharmacyOnly, { user: user("warehouse_staff") }), (e) => e.status === 403);
  assert.throws(() => passes(pharmacyOnly, { user: user("user") }), /does not belong to an organization/);
  assert.throws(() => passes(pharmacyOnly, { user: user("pharmacy_staff", { state: "pending" }) }), /waiting for approval/);
  assert.throws(() => passes(requireWarehouseStaff, { user: user("warehouse_staff", { state: "inactive" }) }), /inactive/);
  const managerOnly = requireRole("pharmacy_manager");
  assert.equal(passes(managerOnly, { user: user("pharmacy_manager") }), true);
  assert.throws(() => passes(managerOnly, { user: user("pharmacy_staff") }), (e) => e.status === 403);
});

test("pharmacy staff see only their pharmacy; warehouse staff the pharmacies they supply; nobody sees all", () => {
  assert.deepEqual(visiblePharmacyIds({ user: user("pharmacy_staff") }), [PH1]);
  assert.deepEqual(visiblePharmacyIds({ user: user("warehouse_staff", {}, { suppliedPharmacyIds: [PH2] }) }), [PH2]);
  assert.deepEqual(visiblePharmacyIds({ user: user("main_admin") }), []);
  assert.deepEqual(visiblePharmacyIds({ user: user("user") }), []);
  assert.doesNotThrow(() => assertCanSee({ user: user("pharmacy_staff") }, PH1));
  assert.throws(() => assertCanSee({ user: user("pharmacy_staff") }, PH2, "Order"), (e) => e instanceof HttpError && e.status === 404 && /Order not found/.test(e.message));
  const warehouse = { user: user("warehouse_staff", {}, { suppliedPharmacyIds: [PH1] }) };
  assert.doesNotThrow(() => assertCanSee(warehouse, PH1, "Order", IDS.warehouse));
  assert.throws(() => assertCanSee(warehouse, PH1, "Order", "another-warehouse"), (e) => e.status === 404);
});

test("validation returns 400 with per-field messages, including nested items", () => {
  const schema = z.object({ items: z.array(z.object({ batchId: id, quantity: int(1, 100) })).min(1), note: text(5) });
  assert.deepEqual(parse(schema, { items: [{ batchId: PH1, quantity: "3" }], note: "  ok " }), {
    items: [{ batchId: PH1, quantity: 3 }],
    note: "ok",
  });
  assert.throws(
    () => parse(schema, { items: [{ batchId: "nope", quantity: 0 }], note: "too long" }),
    (e) =>
      e.status === 400 &&
      e.details.fields["items.0.batchId"] === "must be a valid id" &&
      e.details.fields["items.0.quantity"] === "must be at least 1" &&
      /at most 5/.test(e.details.fields.note)
  );
  assert.throws(() => parse(schema, { items: [] }), (e) => e.status === 400 && "items" in e.details.fields);
});
