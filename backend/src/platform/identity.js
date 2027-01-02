// Who is calling, and what may they do? Shared by every authenticated API
// (pharmacy, warehouse, cold chain).
//
// The Next.js server forwards the user's Supabase access token as
// "Authorization: Bearer <jwt>". The token is verified with getClaims() and the
// user's access is read from the database function user_access(), the same
// summary the web app's middleware uses: platform role, organization and
// membership role. Nothing is taken from user_metadata.
//
// Database access in the routes uses the service-role client, which bypasses
// row level security, so the flags and scope ids set here are what keep each
// organization to its own data.
//
// req.user:
//   state            see user_access(): only 'active' (organization member) and
//                    'platform' (the platform admin) may use the API
//   platformRole     'main_admin' | null
//   organization     { id, name, type, status, pharmacyId, warehouseId } | null
//   orgRole          stored key of the membership role: pharmacy_manager
//                    (Pharmacy admin), pharmacy_staff, warehouse_manager
//                    (Warehouse admin), warehouse_staff, delivery_operator
//                    (Warehouse driver)
//   isManager        pharmacy admin or warehouse admin of an active organization
//   isPharmacyStaff  member of an active pharmacy organization (pharmacyId set)
//   isWarehouseStaff manager or staff of an active warehouse organization
//                    (warehouseId set); not its drivers
//   isDriver         driver of an active warehouse organization: the Driver
//                    Portal only
//   deliveryOrgId    the warehouse organization of a warehouse member or
//                    driver: it owns the fleet and carries its own shipments
//   isMainAdmin      the platform owner: platform administration, no real
//                    pharmacy's or warehouse's data. In Pharmacy or Warehouse
//                    mode (workspaceMode) the owner is also the manager of
//                    the test organization of that type (state 'active'),
//                    and every flag above follows that membership.
//   workspaceMode    the owner's mode: platform | pharmacy | warehouse
//   isAdmin          always false: the old all-access admin role is gone
//   role             legacy role name for code and messages that still use it:
//                    pharmacy_staff, warehouse_staff, driver, main_admin, user

const supabase = require("../config/supabase");
const { HttpError, unwrap } = require("../warehouse/errors");

const STATE_MESSAGES = {
  inactive: "Your account is inactive. Contact your organization's admin.",
  no_organization: "Your account does not belong to an organization yet. Ask your organization's admin to add you.",
  pending: "Your organization is waiting for approval.",
  rejected: "Your organization's registration was rejected.",
  suspended: "Your organization is suspended.",
  deactivated: "Your organization is deactivated.",
  membership_suspended: "Your access to this organization is suspended.",
  membership_deactivated: "Your access to this organization was removed.",
};

function legacyRole(access) {
  if (access.state === "platform") return access.platformRole;
  if (access.state !== "active") return "user";
  if (access.membership.role === "delivery_operator") return "driver";
  return `${access.organization.type}_staff`;
}

function toUser(access) {
  const usable = access.state === "active" || access.state === "platform";
  const member = access.state === "active";
  const org = member ? access.organization : null;
  const type = org?.type;
  const isDriver = type === "warehouse" && access.membership.role === "delivery_operator";
  return {
    id: access.userId,
    email: access.email,
    fullName: access.fullName,
    state: access.state,
    stateMessage: STATE_MESSAGES[access.state] ?? null,
    isActive: usable,
    platformRole: access.platformRole ?? null,
    isMainAdmin: access.platformRole === "main_admin",
    workspaceMode: access.workspaceMode ?? null,
    isAdmin: false,
    organization: org,
    orgRole: member ? access.membership.role : null,
    isManager: member && Boolean(access.membership.isManager),
    isPharmacyStaff: type === "pharmacy" && Boolean(org.pharmacyId),
    isWarehouseStaff: type === "warehouse" && Boolean(org.warehouseId) && !isDriver,
    isDriver,
    pharmacyId: type === "pharmacy" ? org.pharmacyId : null,
    warehouseId: type === "warehouse" && !isDriver ? org.warehouseId : null,
    deliveryOrgId: type === "warehouse" ? org.id : null,
    role: legacyRole(access),
  };
}

// Verifies the bearer token and loads req.user. Throws HttpError (401/403);
// each module's error handler turns it into JSON.
async function loadUser(req) {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get("authorization") ?? "");
  if (!match) throw new HttpError(401, "Missing access token");

  // getClaims() throws, rather than returning an error, for malformed tokens.
  const { data, error } = await supabase.auth.getClaims(match[1]).catch((thrown) => ({ error: thrown }));
  const userId = data?.claims?.sub;
  if (error || !userId) throw new HttpError(401, "Session is invalid or has expired");

  const access = unwrap(await supabase.rpc("user_access", { p_user: userId }));
  if (!access) throw new HttpError(403, "No profile exists for this user");

  req.user = toUser(access);
  // Forwarded as-is when one module hands work to another module's API.
  req.accessToken = match[1];
  return req.user;
}

module.exports = { STATE_MESSAGES, toUser, loadUser, legacyRole };
