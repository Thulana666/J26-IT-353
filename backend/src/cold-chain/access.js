// Who may see and run cold-chain monitoring (Component 2). The API reads with
// the service-role client, so these checks are what keep each organization to
// its own shipments, as row level security does for direct reads:
//
//   pharmacy staff     shipments to their pharmacy
//   warehouse staff    shipments from their warehouse; they start monitoring
//                      when they dispatch (the warehouse hand-off)
//   delivery manager   shipments their organization carries; drivers, trucks
//                      and devices of their organization; trip allocation and
//                      start
//   delivery operator  the Driver Portal only (routes/driver.js)

const supabase = require("../config/supabase");
const { HttpError, unwrap } = require("./errors");

const NONE = "00000000-0000-0000-0000-000000000000";

const isCarrierManager = (user) => Boolean(user?.isDelivery && user.isManager);

function refuse(user, message) {
  if (user && !user.isActive) return new HttpError(403, user.stateMessage ?? "Your account is inactive");
  return new HttpError(403, message);
}

// Monitoring lists, details, alerts: pharmacy, warehouse, delivery managers.
function requireViewer(req, _res, next) {
  const { user } = req;
  if (!(user?.isPharmacyStaff || user?.isWarehouseStaff || isCarrierManager(user))) {
    throw refuse(user, "Your role does not allow this");
  }
  next();
}

// Monitoring settings and driver issues: the sending warehouse or the carrier.
function requireOperator(req, _res, next) {
  const { user } = req;
  if (!(user?.isWarehouseStaff || isCarrierManager(user))) {
    throw refuse(user, "Only the warehouse or the delivery organization can do this");
  }
  next();
}

// Fleet, devices, trip allocation and start: the carrier's managers.
function requireCarrierManager(req, _res, next) {
  if (!isCarrierManager(req.user)) throw refuse(req.user, "Only a delivery manager can do this");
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

// The only active delivery organization, when there is exactly one: shipments
// without a carrier go to it (as the database's sole_delivery_organization()).
async function soleCarrierId() {
  const rows = unwrap(
    await supabase.from("organizations").select("id").eq("type", "delivery").eq("status", "active").limit(2)
  );
  return rows.length === 1 ? rows[0].id : null;
}

// Throws 404 unless the user may see the shipment.
async function assertCanSeeShipment(req, shipmentId, what = "Monitored shipment") {
  const { user } = req;
  const parties = await shipmentParties(shipmentId);
  const visible =
    parties &&
    ((user.isPharmacyStaff && parties.pharmacy_id === user.pharmacyId) ||
      (user.isWarehouseStaff && parties.warehouse_id === user.warehouseId) ||
      (user.isDelivery &&
        (parties.delivery_organization_id === user.deliveryOrgId ||
          (!parties.delivery_organization_id && (await soleCarrierId()) === user.deliveryOrgId))));
  if (!visible) throw new HttpError(404, `${what} not found`);
  return parties;
}

// Adds the filters for a list of cold_chain_shipments (or a table with
// shipment_id and pharmacy_id). `select` is the list's select; the returned
// select embeds the shipment for warehouse and carrier filters.
function scopeShipmentList(req, select) {
  const { user } = req;
  if (user.isPharmacyStaff) return { select, apply: (q) => q.eq("pharmacy_id", user.pharmacyId) };
  const scoped = `${select}, scope:shipments!inner(warehouse_id, delivery_organization_id)`;
  if (user.isWarehouseStaff) return { select: scoped, apply: (q) => q.eq("scope.warehouse_id", user.warehouseId) };
  if (user.isDelivery) return { select: scoped, apply: (q) => q.eq("scope.delivery_organization_id", user.deliveryOrgId) };
  return { select, apply: (q) => q.eq("pharmacy_id", NONE) };
}

// Fleet rows (drivers, trucks, devices) must belong to the manager's organization.
async function assertOwnFleet(req, table, rowId, what) {
  const row = unwrap(await supabase.from(table).select("organization_id").eq("id", rowId).maybeSingle());
  if (!row || row.organization_id !== req.user.deliveryOrgId) throw new HttpError(404, `${what} not found`);
}

module.exports = {
  requireViewer,
  requireOperator,
  requireCarrierManager,
  shipmentParties,
  soleCarrierId,
  assertCanSeeShipment,
  scopeShipmentList,
  assertOwnFleet,
};
