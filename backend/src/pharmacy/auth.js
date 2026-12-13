// Authentication and access for the pharmacy API (Component 4 in the repo's
// numbering). The user's access comes from their organization membership
// (platform/identity.js); profiles.role is no longer read. Database access uses
// the service-role client, so every permission check happens in these
// middlewares and in the routes.
//
//   pharmacy staff    members of an active pharmacy organization: their own
//                     pharmacy only
//   pharmacy manager  also the pharmacy profile and stock corrections
//   warehouse staff   order fulfilment, discrepancy reports and returns of the
//                     pharmacies their warehouse supplies
//   Main Admin        the shared product catalogue (routes/admin.js); a
//                     pharmacy's data only through an inspection session in
//                     row level security, not this API

const supabase = require("../config/supabase");
const { HttpError, unwrap } = require("./errors");
const { UUID_RE } = require("../warehouse/validation");
const { loadUser } = require("../platform/identity");

// Pharmacies a warehouse supplies: those that order from it by default, and
// any that sent it an order, shipment or return.
async function suppliedPharmacyIds(warehouseId) {
  const results = await Promise.all([
    supabase.from("pharmacies").select("id").eq("warehouse_id", warehouseId),
    supabase.from("purchase_orders").select("pharmacy_id").eq("warehouse_id", warehouseId),
    supabase.from("shipments").select("pharmacy_id").eq("warehouse_id", warehouseId),
    supabase.from("return_requests").select("pharmacy_id").eq("warehouse_id", warehouseId),
  ]);
  const ids = new Set();
  for (const result of results) for (const row of unwrap(result)) ids.add(row.id ?? row.pharmacy_id);
  return [...ids];
}

async function authenticate(req, _res, next) {
  const user = await loadUser(req);
  if (user.isWarehouseStaff) user.suppliedPharmacyIds = await suppliedPharmacyIds(user.warehouseId);
  next();
}

const CHECKS = {
  pharmacy_staff: (user) => user.isPharmacyStaff,
  warehouse_staff: (user) => user.isWarehouseStaff,
  pharmacy_manager: (user) => user.isPharmacyStaff && user.isManager,
  delivery_manager: (user) => user.isDelivery && user.isManager,
  main_admin: (user) => user.isMainAdmin,
};

// Allows usable accounts that pass one of the checks above.
function requireRole(...roles) {
  return (req, _res, next) => {
    const { user } = req;
    if (!user?.isActive) throw new HttpError(403, user?.stateMessage ?? "Your account is inactive");
    if (!roles.some((role) => CHECKS[role]?.(user))) throw new HttpError(403, "Your role does not allow this");
    next();
  };
}

const requirePharmacyStaff = requireRole("pharmacy_staff");
const requirePharmacyManager = requireRole("pharmacy_manager");
const requireWarehouseStaff = requireRole("warehouse_staff");
const requireAnyStaff = requireRole("pharmacy_staff", "warehouse_staff");
const requireMainAdmin = requireRole("main_admin");

const PHARMACY_SELECT =
  "id, code, name, warehouse_id, location_id, address, phone, license_number, default_lead_time_days, " +
  "default_review_period_days, default_service_level, burn_rate_window_days, near_expiry_days, " +
  "tax_rate_percent, max_discount_percent, currency, is_active, created_at, updated_at";

// Sets req.pharmacy for routes that work inside one pharmacy: always the
// user's own (an X-Pharmacy-Id header naming another pharmacy is refused).
async function pharmacyScope(req, _res, next) {
  const { user } = req;
  if (!user.isPharmacyStaff) throw new HttpError(403, "Only pharmacy staff can use this");
  const requested = req.get("x-pharmacy-id") || undefined;
  if (requested && !UUID_RE.test(requested)) throw new HttpError(400, "X-Pharmacy-Id is not a valid id");
  if (requested && requested !== user.pharmacyId) throw new HttpError(404, "Pharmacy not found");

  const pharmacy = unwrap(await supabase.from("pharmacies").select(PHARMACY_SELECT).eq("id", user.pharmacyId).maybeSingle());
  if (!pharmacy) throw new HttpError(404, "Pharmacy not found");
  req.pharmacy = pharmacy;
  next();
}

// For lists shared with the warehouse (orders, shipments, discrepancies,
// returns): which pharmacy ids may the user see? Never "all".
function visiblePharmacyIds(req) {
  const { user } = req;
  if (user.isPharmacyStaff) return [user.pharmacyId];
  if (user.isWarehouseStaff) return user.suppliedPharmacyIds ?? [];
  return [];
}

// Throws 404 unless the user may see records of this pharmacy. For warehouse
// staff, a record that names its warehouse (orders, shipments, returns) must
// also be addressed to their warehouse.
function assertCanSee(req, pharmacyId, what = "Record", warehouseId = undefined) {
  if (!visiblePharmacyIds(req).includes(pharmacyId)) throw new HttpError(404, `${what} not found`);
  if (req.user.isWarehouseStaff && warehouseId !== undefined && warehouseId !== req.user.warehouseId) {
    throw new HttpError(404, `${what} not found`);
  }
}

module.exports = {
  authenticate,
  requireRole,
  requirePharmacyManager,
  requireMainAdmin,
  requirePharmacyStaff,
  requireWarehouseStaff,
  requireAnyStaff,
  pharmacyScope,
  visiblePharmacyIds,
  assertCanSee,
  PHARMACY_SELECT,
};
