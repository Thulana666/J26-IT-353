// The signed-in user's access, from the database function my_access() (see
// supabase/migrations/20261215000000_platform_access.sql). The backend
// authorizes from the same summary (backend/src/platform/identity.js).
//
// state: active | platform may use the application; every other state
// (pending, rejected, suspended, deactivated, no_organization, inactive,
// membership_suspended, membership_deactivated) sees the status page only.

export const USABLE_STATES = ["active", "platform"];

export const isUsable = (access) => USABLE_STATES.includes(access?.state);

// The Main Admin's open inspection session, or null. While it is open the
// Main Admin sees the inspected organization's workspace, read-only.
export const activeInspection = (access) => (access?.platformRole === "main_admin" ? access.inspection ?? null : null);

// Role name the existing pages and navigation still check:
// pharmacy_staff, warehouse_staff, driver, delivery_manager, main_admin,
// super_admin, or user (no access). During an inspection: the inspected
// organization's workspace (as backend/src/platform/identity.js).
export function legacyRole(access) {
  const inspection = activeInspection(access);
  if (inspection) {
    return inspection.organizationType === "delivery" ? "delivery_manager" : `${inspection.organizationType}_staff`;
  }
  if (access?.state === "platform") return access.platformRole;
  if (access?.state !== "active") return "user";
  const role = access.membership.role;
  if (role === "delivery_operator") return "driver";
  if (role === "delivery_manager") return "delivery_manager";
  return `${access.organization.type}_staff`;
}

// Where a usable account starts.
export function homeFor(access) {
  return access?.membership?.role === "delivery_operator" ? "/driver/dashboard" : "/dashboard";
}

export const ORGANIZATION_TYPES = {
  pharmacy: "Pharmacy",
  warehouse: "Warehouse",
  delivery: "Delivery organization",
};

// Copy for the status page.
export const STATE_COPY = {
  pending: {
    title: "Registration under review",
    message: "Your organization is waiting for approval by the PharmaTwin administrator. You can sign in again once it is approved.",
  },
  rejected: {
    title: "Registration not approved",
    message: "Your organization's registration was not approved.",
  },
  suspended: {
    title: "Organization suspended",
    message: "Your organization's access is suspended. Contact the PharmaTwin administrator.",
  },
  deactivated: {
    title: "Organization deactivated",
    message: "Your organization no longer has access to PharmaTwin.",
  },
  no_organization: {
    title: "Waiting to be added to a team",
    message: "Your account is ready. Ask your organization's manager to add you using the email address below.",
  },
  membership_suspended: {
    title: "Access suspended",
    message: "Your access to your organization is suspended. Contact your organization's manager.",
  },
  membership_deactivated: {
    title: "Access removed",
    message: "Your access to your organization was removed. Contact your organization's manager.",
  },
  inactive: {
    title: "Account inactive",
    message: "Your account is inactive. Contact the PharmaTwin administrator.",
  },
};
