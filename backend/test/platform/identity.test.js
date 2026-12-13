// toUser(): what the backend lets an account do, from user_access().
process.env.SUPABASE_URL ??= "http://localhost:54321";
process.env.SUPABASE_SECRET_KEY ??= "test-key";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { toUser } = require("../../src/platform/identity");
const { accessFor, IDS } = require("../support/access");

describe("toUser", () => {
  test("the Main Admin without an inspection has no organization", () => {
    const user = toUser(accessFor("main_admin"));
    assert.deepEqual(
      [user.isMainAdmin, user.organization, user.isPharmacyStaff, user.isWarehouseStaff, user.isDelivery, user.readOnly, user.role],
      [true, null, false, false, false, false, "main_admin"]
    );
  });

  test("during an inspection the Main Admin sees the organization as its manager, read-only", () => {
    const pharmacy = toUser(accessFor("main_admin", { inspecting: "pharmacy" }));
    assert.deepEqual(
      [pharmacy.isPharmacyStaff, pharmacy.pharmacyId, pharmacy.isManager, pharmacy.orgRole, pharmacy.readOnly, pharmacy.role],
      [true, IDS.pharmacy, true, "pharmacy_manager", true, "pharmacy_staff"]
    );
    const delivery = toUser(accessFor("main_admin", { inspecting: "delivery" }));
    assert.deepEqual([delivery.isDelivery, delivery.deliveryOrgId, delivery.role], [true, IDS.delivery, "delivery_manager"]);
  });

  test("an inspection field on any other account is ignored", () => {
    const access = { ...accessFor("super_admin"), inspection: accessFor("main_admin", { inspecting: "pharmacy" }).inspection };
    const user = toUser(access);
    assert.deepEqual([user.organization, user.readOnly, user.inspection], [null, false, null]);
  });
});
