// user_access() results for route tests with a fake Supabase client: the
// summary the backend authorizes from (see supabase/migrations/
// 20261215000000_platform_access.sql, 20261218000000_simplified_roles.sql and
// src/platform/identity.js).

const IDS = {
  pharmacy: "11111111-1111-4111-8111-111111111111",
  warehouse: "77777777-7777-4777-8777-777777777777",
  // The warehouse's organization: it owns the fleet and carries its shipments.
  warehouseOrg: "88888888-8888-4888-8888-888888888888",
};

const ORG_TYPE = {
  pharmacy_manager: "pharmacy",
  pharmacy_staff: "pharmacy",
  warehouse_manager: "warehouse",
  warehouse_staff: "warehouse",
  delivery_operator: "warehouse",
};

// role: an organization role above ("delivery_operator" is a warehouse's
// Driver), "main_admin" (the platform owner), or "user" (an account in no
// organization). state overrides the computed state, for example "inactive"
// or "pending". mode: "pharmacy" or "warehouse" gives the Main Admin that test
// mode (the test organization's manager).
function accessFor(
  role,
  { userId = "user-1", pharmacyId = IDS.pharmacy, warehouseId = IDS.warehouse, warehouseOrgId = IDS.warehouseOrg, state, mode } = {}
) {
  if (role === "main_admin" && mode) {
    const manager = accessFor(`${mode}_manager`, { userId, pharmacyId, warehouseId, warehouseOrgId, state });
    return { ...manager, platformRole: "main_admin", workspaceMode: mode, organization: { ...manager.organization, isTest: true } };
  }
  const base = { userId, email: `${userId}@test.local`, fullName: "Test User", profileStatus: state === "inactive" ? "inactive" : "active" };
  if (role === "main_admin") {
    return { ...base, platformRole: role, workspaceMode: "platform", state: state ?? "platform", membership: null, organization: null };
  }
  const type = ORG_TYPE[role];
  if (!type) return { ...base, platformRole: null, state: state ?? "no_organization", membership: null, organization: null };
  return {
    ...base,
    platformRole: null,
    state: state ?? "active",
    membership: { id: `${userId}-membership`, role, roleLabel: role, status: "active", isManager: role.endsWith("_manager") },
    organization: {
      id: type === "warehouse" ? warehouseOrgId : `${type}-org`,
      name: `Test ${type}`,
      type,
      status: state && state !== "inactive" ? state : "active",
      statusReason: null,
      pharmacyId: type === "pharmacy" ? pharmacyId : null,
      warehouseId: type === "warehouse" ? warehouseId : null,
    },
  };
}

module.exports = { accessFor, IDS };
