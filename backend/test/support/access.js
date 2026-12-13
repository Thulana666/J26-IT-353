// user_access() results for route tests with a fake Supabase client: the
// summary the backend authorizes from (see supabase/migrations/
// 20261215000000_platform_access.sql and src/platform/identity.js).

const IDS = {
  pharmacy: "11111111-1111-4111-8111-111111111111",
  warehouse: "77777777-7777-4777-8777-777777777777",
  delivery: "88888888-8888-4888-8888-888888888888",
};

const ORG_TYPE = {
  pharmacy_manager: "pharmacy",
  pharmacy_staff: "pharmacy",
  warehouse_manager: "warehouse",
  warehouse_staff: "warehouse",
  delivery_manager: "delivery",
  delivery_operator: "delivery",
};

// role: an organization role above, "main_admin", "super_admin", or "user"
// (an account in no organization). state overrides the computed state, for
// example "inactive" or "pending". inspecting: an organization type; gives the
// Main Admin an open inspection session for that test organization.
function accessFor(
  role,
  { userId = "user-1", pharmacyId = IDS.pharmacy, warehouseId = IDS.warehouse, deliveryOrgId = IDS.delivery, state, inspecting } = {}
) {
  const base = { userId, email: `${userId}@test.local`, fullName: "Test User", profileStatus: state === "inactive" ? "inactive" : "active", inspection: null };
  if (role === "main_admin" || role === "super_admin") {
    const inspection = inspecting && {
      id: `${userId}-inspection`,
      organizationId: inspecting === "delivery" ? deliveryOrgId : `${inspecting}-org`,
      organizationName: `Test ${inspecting}`,
      organizationType: inspecting,
      reason: "Test inspection",
      startedAt: "2026-12-13T00:00:00Z",
      expiresAt: "2026-12-13T01:00:00Z",
      pharmacyId: inspecting === "pharmacy" ? pharmacyId : null,
      warehouseId: inspecting === "warehouse" ? warehouseId : null,
    };
    return { ...base, platformRole: role, state: state ?? "platform", membership: null, organization: null, inspection: inspection ?? null };
  }
  const type = ORG_TYPE[role];
  if (!type) return { ...base, platformRole: null, state: state ?? "no_organization", membership: null, organization: null };
  const orgId = type === "delivery" ? deliveryOrgId : `${type}-org`;
  return {
    ...base,
    platformRole: null,
    state: state ?? "active",
    membership: { id: `${userId}-membership`, role, roleLabel: role, status: "active", isManager: role.endsWith("_manager") },
    organization: {
      id: orgId,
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
