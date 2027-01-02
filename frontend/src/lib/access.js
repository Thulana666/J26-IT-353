// The signed-in user's access, from the database function my_access() (see
// supabase/migrations/20261215000000_platform_access.sql). The backend
// authorizes from the same summary (backend/src/platform/identity.js).
//
// state: active | platform may use the application; every other state
// (pending, rejected, suspended, deactivated, no_organization, inactive,
// membership_suspended, membership_deactivated) sees the status page only.

export const USABLE_STATES = ["active", "platform"];

export const isUsable = (access) => USABLE_STATES.includes(access?.state);

// The six roles and what people read for them. The keys are the stored values:
// organization_memberships.role, and profiles.platform_role for the platform
// admin. An organization admin (isManager) manages their own organization's
// staff; the platform admin approves and suspends organizations.
export const ROLE_LABELS = {
  main_admin: "Platform admin",
  pharmacy_manager: "Pharmacy admin",
  pharmacy_staff: "Pharmacy staff",
  warehouse_manager: "Warehouse admin",
  warehouse_staff: "Warehouse staff",
  delivery_operator: "Warehouse driver",
};

export const roleLabel = (role) => ROLE_LABELS[role] ?? role;

// The signed-in user's own role. In Pharmacy or Warehouse mode the platform
// admin sees which test role they are working in.
export function accessRoleLabel(access) {
  const member = access?.membership ? roleLabel(access.membership.role) : null;
  if (access?.platformRole) return member ? `${roleLabel(access.platformRole)} (test ${member})` : roleLabel(access.platformRole);
  return member ?? "No organization";
}

// Role name the pages and navigation check: pharmacy_manager (Pharmacy admin),
// pharmacy_staff, warehouse_manager (Warehouse admin), warehouse_staff, driver
// (Warehouse driver, who uses the Driver Portal only), main_admin (Platform
// admin), or user (no access). In Pharmacy or Warehouse mode the platform
// admin's state is 'active' and the role is the test organization's.
export function legacyRole(access) {
  if (access?.state === "platform") return access.platformRole;
  if (access?.state !== "active") return "user";
  const { role, isManager } = access.membership;
  if (role === "delivery_operator") return "driver";
  return `${access.organization.type}_${isManager ? "manager" : "staff"}`;
}

// Where a usable account starts.
export function homeFor(access) {
  return access?.membership?.role === "delivery_operator" ? "/driver/dashboard" : "/dashboard";
}

// Organization types that can register. Delivery is run by the warehouse
// (drivers are warehouse members); "delivery" remains only on old, deactivated
// organizations.
export const ORGANIZATION_TYPES = {
  pharmacy: "Pharmacy",
  warehouse: "Warehouse",
};

export const organizationTypeLabel = (type) =>
  ORGANIZATION_TYPES[type] ?? (type === "delivery" ? "Delivery (retired, merged into a warehouse)" : type);

// Copy for the status page.
export const STATE_COPY = {
  pending: {
    title: "Registration under review",
    message: "Your organization is waiting for approval by the PharmaTwin platform admin. You can sign in again once it is approved.",
  },
  rejected: {
    title: "Registration not approved",
    message: "Your organization's registration was not approved.",
  },
  suspended: {
    title: "Organization suspended",
    message: "Your organization's access is suspended. Contact the PharmaTwin platform admin.",
  },
  deactivated: {
    title: "Organization deactivated",
    message: "Your organization no longer has access to PharmaTwin.",
  },
  no_organization: {
    title: "Waiting to be added to a team",
    message: "Your account is ready. Ask your organization's admin to add you using the email address below.",
  },
  membership_suspended: {
    title: "Access suspended",
    message: "Your access to your organization is suspended. Contact your organization's admin.",
  },
  membership_deactivated: {
    title: "Access removed",
    message: "Your access to your organization was removed. Contact your organization's admin.",
  },
  inactive: {
    title: "Account inactive",
    message: "Your account is inactive. Contact your organization's admin.",
  },
};
