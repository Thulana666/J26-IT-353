// Who is calling, and what may they do? Shared by every authenticated API
// (pharmacy, warehouse, cold chain).
//
// The Next.js server forwards the user's Supabase access token as
// "Authorization: Bearer <jwt>". The token is verified with getClaims() and the
// user's access is read from the database function user_access(), the same
// summary the web app's middleware uses: platform role, organization,
// membership role and any Main Admin inspection session. Nothing is taken from
// user_metadata.
//
// Database access in the routes uses the service-role client, which bypasses
// row level security, so the flags and scope ids set here are what keep each
// organization to its own data.
//
// req.user:
//   state            see user_access(): only 'active' (organization member) and
//                    'platform' (Super Admin, Main Admin) may use the API
//   platformRole     'super_admin' | 'main_admin' | null
//   organization     { id, name, type, status, pharmacyId, warehouseId } | null
//   orgRole          pharmacy_manager, pharmacy_staff, warehouse_manager,
//                    warehouse_staff, delivery_manager, delivery_operator
//   isManager        manager role in an active organization
//   isPharmacyStaff  member of an active pharmacy organization (pharmacyId set)
//   isWarehouseStaff member of an active warehouse organization (warehouseId set)
//   isDelivery       member of an active delivery organization (deliveryOrgId set)
//   isMainAdmin, isSuperAdmin
//   isAdmin          always false: the old all-access admin role is gone. The
//                    Main Admin reads an organization only through an
//                    inspection session.
//   inspection       the Main Admin's open inspection session, or null. While
//                    it is open the Main Admin sees the inspected
//                    organization's workspace as its manager would (the
//                    organization fields above are set from the session), and
//                    every request that is not a read is refused (readOnly).
//   readOnly         true during an inspection
//   role             legacy role name for code and messages that still use it:
//                    pharmacy_staff, warehouse_staff, driver, delivery_manager,
//                    main_admin, super_admin, user

const supabase = require("../config/supabase");
const { HttpError, unwrap } = require("../warehouse/errors");

const STATE_MESSAGES = {
  inactive: "Your account is inactive. Contact the Main Admin.",
  no_organization: "Your account does not belong to an organization yet. Ask your organization's manager to add you.",
  pending: "Your organization is waiting for approval.",
  rejected: "Your organization's registration was rejected.",
  suspended: "Your organization is suspended.",
  deactivated: "Your organization is deactivated.",
  membership_suspended: "Your access to this organization is suspended.",
  membership_deactivated: "Your access to this organization was removed.",
};

// An open inspection session of the Main Admin, as an organization membership:
// the inspected organization with its manager's view (writes are refused).
function inspectedOrganization(access) {
  const s = access.platformRole === "main_admin" ? access.inspection : null;
  if (!s) return null;
  return {
    id: s.organizationId,
    name: s.organizationName,
    type: s.organizationType,
    pharmacyId: s.pharmacyId ?? null,
    warehouseId: s.warehouseId ?? null,
  };
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function legacyRole(access) {
  const inspected = inspectedOrganization(access);
  if (inspected) return inspected.type === "delivery" ? "delivery_manager" : `${inspected.type}_staff`;
  if (access.state === "platform") return access.platformRole;
  if (access.state !== "active") return "user";
  const role = access.membership.role;
  if (role === "delivery_operator") return "driver";
  if (role === "delivery_manager") return "delivery_manager";
  return `${access.organization.type}_staff`;
}

function toUser(access) {
  const usable = access.state === "active" || access.state === "platform";
  const inspected = inspectedOrganization(access);
  const member = access.state === "active";
  const org = member ? access.organization : inspected;
  const type = org?.type;
  return {
    id: access.userId,
    email: access.email,
    fullName: access.fullName,
    state: access.state,
    stateMessage: STATE_MESSAGES[access.state] ?? null,
    isActive: usable,
    platformRole: access.platformRole ?? null,
    isMainAdmin: access.platformRole === "main_admin",
    isSuperAdmin: access.platformRole === "super_admin",
    isAdmin: false,
    organization: org,
    orgRole: member ? access.membership.role : inspected ? `${type}_manager` : null,
    isManager: member ? Boolean(access.membership.isManager) : Boolean(inspected),
    isPharmacyStaff: type === "pharmacy" && Boolean(org.pharmacyId),
    isWarehouseStaff: type === "warehouse" && Boolean(org.warehouseId),
    isDelivery: type === "delivery",
    pharmacyId: type === "pharmacy" ? org.pharmacyId : null,
    warehouseId: type === "warehouse" ? org.warehouseId : null,
    deliveryOrgId: type === "delivery" ? org.id : null,
    inspection: inspected ? access.inspection : null,
    readOnly: Boolean(inspected),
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
  if (req.user.readOnly && !READ_METHODS.has(req.method)) {
    throw new HttpError(403, `You are inspecting ${req.user.organization.name} read-only. End the inspection to make changes.`);
  }
  // Forwarded as-is when one module hands work to another module's API.
  req.accessToken = match[1];
  return req.user;
}

module.exports = { STATE_MESSAGES, toUser, loadUser, legacyRole };
