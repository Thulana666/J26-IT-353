// Who may see and run cold-chain monitoring (Component 2). The API reads with
// the service-role client, so these checks are what keep each organization to
// its own shipments, as row level security does for direct reads:
//
//   pharmacy staff     shipments to their pharmacy
//   warehouse staff    shipments from their warehouse; they start monitoring
//                      when they dispatch (the warehouse hand-off)
//   warehouse admin    also the warehouse's drivers, trucks and devices, trip
//                      allocation and start (the warehouse runs its own
//                      deliveries)
//   driver             a warehouse member with the Warehouse driver role: the Driver
//                      Portal only (routes/driver.js)

const supabase = require("../config/supabase");
const { HttpError, unwrap } = require("./errors");

const NONE = "00000000-0000-0000-0000-000000000000";

const isCarrierManager = (user) => Boolean(user?.isWarehouseStaff && user.isManager);

function refuse(user, message) {
  if (user && !user.isActive) return new HttpError(403, user.stateMessage ?? "Your account is inactive");
  return new HttpError(403, message);
}

// Monitoring lists, details, alerts: pharmacy and warehouse staff.
function requireViewer(req, _res, next) {
  const { user } = req;
  if (!(user?.isPharmacyStaff || user?.isWarehouseStaff)) {
    throw refuse(user, "Your role does not allow this");
  }
  next();
}

// Monitoring settings and driver issues: the sending warehouse.
function requireOperator(req, _res, next) {
  const { user } = req;
  if (!user?.isWarehouseStaff) throw refuse(user, "Only the warehouse can do this");
  next();
}

// Fleet, devices, trip allocation and start: the warehouse's managers.
function requireCarrierManager(req, _res, next) {
  if (!isCarrierManager(req.user)) throw refuse(req.user, "Only a warehouse admin can do this");
  next();
}

async function shipmentParties(shipmentId) {
  return unwrap(
    await supabase
      .from("shipments")
      .select("id, pharmacy_id, warehouse_id, delivery_organization_id")
      .eq("id", shipmentId)
      .maybeSingle()
  );
}

// Throws 404 unless the user may see the shipment.
async function assertCanSeeShipment(req, shipmentId, what = "Monitored shipment") {
  const { user } = req;
  const parties = await shipmentParties(shipmentId);
  const visible =
    parties &&
    ((user.isPharmacyStaff && parties.pharmacy_id === user.pharmacyId) ||
      (user.isWarehouseStaff && parties.warehouse_id === user.warehouseId));
  if (!visible) throw new HttpError(404, `${what} not found`);
  return parties;
}

// Adds the filters for a list of cold_chain_shipments (or a table with
// shipment_id and pharmacy_id). `select` is the list's select; the returned
// select embeds the shipment for warehouse and carrier filters.
function scopeShipmentList(req, select) {
  const { user } = req;
  if (user.isPharmacyStaff) return { select, apply: (q) => q.eq("pharmacy_id", user.pharmacyId) };
  const scoped = `${select}, scope:shipments!inner(warehouse_id)`;
  if (user.isWarehouseStaff) return { select: scoped, apply: (q) => q.eq("scope.warehouse_id", user.warehouseId) };
  return { select, apply: (q) => q.eq("pharmacy_id", NONE) };
}

// Fleet rows (drivers, trucks, devices) must belong to the manager's warehouse organization.
async function assertOwnFleet(req, table, rowId, what) {
  const row = unwrap(await supabase.from(table).select("organization_id").eq("id", rowId).maybeSingle());
  if (!row || row.organization_id !== req.user.deliveryOrgId) throw new HttpError(404, `${what} not found`);
}

module.exports = {
  requireViewer,
  requireOperator,
  requireCarrierManager,
  shipmentParties,
  assertCanSeeShipment,
  scopeShipmentList,
  assertOwnFleet,
};
