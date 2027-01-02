// toUser(): what the backend lets an account do, from user_access().
process.env.SUPABASE_URL ??= "http://localhost:54321";
process.env.SUPABASE_SECRET_KEY ??= "test-key";

const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const { toUser } = require("../../src/platform/identity");
const { accessFor, IDS } = require("../support/access");

describe("toUser", () => {
  test("the platform owner has no organization and no workspace", () => {
    const user = toUser(accessFor("main_admin"));
    assert.deepEqual(
      [user.isMainAdmin, user.organization, user.isPharmacyStaff, user.isWarehouseStaff, user.isDriver, user.deliveryOrgId, user.role],
      [true, null, false, false, false, null, "main_admin"]
    );
  });

  test("an inspection field from an old database is ignored", () => {
    const access = { ...accessFor("main_admin"), inspection: { organizationId: "x", organizationType: "pharmacy", pharmacyId: IDS.pharmacy } };
    const user = toUser(access);
    assert.deepEqual([user.organization, user.isPharmacyStaff, user.pharmacyId], [null, false, null]);
  });

  test("a warehouse manager runs the fleet of the warehouse's organization", () => {
    const user = toUser(accessFor("warehouse_manager"));
    assert.deepEqual(
      [user.isWarehouseStaff, user.isManager, user.warehouseId, user.deliveryOrgId, user.isDriver, user.role],
      [true, true, IDS.warehouse, IDS.warehouseOrg, false, "warehouse_staff"]
    );
  });

  test("a warehouse's driver gets the Driver Portal only, not the warehouse workspace", () => {
    const user = toUser(accessFor("delivery_operator"));
    assert.deepEqual(
      [user.isDriver, user.isWarehouseStaff, user.warehouseId, user.deliveryOrgId, user.isManager, user.role],
      [true, false, null, IDS.warehouseOrg, false, "driver"]
    );
  });

  test("in Pharmacy or Warehouse mode the owner is the test organization's manager", () => {
    const pharmacy = toUser(accessFor("main_admin", { mode: "pharmacy" }));
    assert.deepEqual(
      [pharmacy.isMainAdmin, pharmacy.workspaceMode, pharmacy.isPharmacyStaff, pharmacy.isManager, pharmacy.pharmacyId, pharmacy.role],
      [true, "pharmacy", true, true, IDS.pharmacy, "pharmacy_staff"]
    );
    const warehouse = toUser(accessFor("main_admin", { mode: "warehouse" }));
    assert.deepEqual(
      [warehouse.isWarehouseStaff, warehouse.isManager, warehouse.warehouseId, warehouse.deliveryOrgId, warehouse.isPharmacyStaff],
      [true, true, IDS.warehouse, IDS.warehouseOrg, false]
    );
  });
});
