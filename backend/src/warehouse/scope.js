// Keeps each warehouse organization to its own warehouse. The warehouse API
// reads with the service-role client (no row level security), so this is
// where another warehouse's data is refused:
//
//   - the request runs in a scope (platform/request-scope.js): store.js
//     readers (warehouses, locations, stock) return the user's warehouse only
//   - a warehouseId in the query or body must be the user's warehouse
//   - storage locations, zones and racks named in a body must be in it
//   - records addressed by id in the path (orders, returns, discrepancies,
//     integration events, zones, racks, locations) must belong to it
// Anything else is answered 404, as if it did not exist.

const supabase = require("../config/supabase");
const { HttpError, unwrap } = require("./errors");
const { runInScope } = require("../platform/request-scope");

const notFound = () => new HttpError(404, "Not found");
const isUuid = (value) => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);

async function rpcWarehouse(fn, param, id) {
  return unwrap(await supabase.rpc(fn, { [param]: id }));
}

async function shipmentWarehouse(shipmentId) {
  const row = unwrap(await supabase.from("shipments").select("warehouse_id").eq("id", shipmentId).maybeSingle());
  return row?.warehouse_id ?? null;
}

// Warehouse of a record addressed in the path, by the first path segment.
// undefined: not a record this guard knows (the route decides).
// null: the record does not exist or has no warehouse.
const PATH_RECORDS = {
  orders: async (id) =>
    unwrap(await supabase.from("purchase_orders").select("warehouse_id").eq("id", id).maybeSingle())?.warehouse_id ?? null,
  returns: async (id) =>
    unwrap(await supabase.from("return_requests").select("warehouse_id").eq("id", id).maybeSingle())?.warehouse_id ?? null,
  discrepancies: async (id) => {
    const row = unwrap(await supabase.from("shipment_discrepancies").select("shipment_id").eq("id", id).maybeSingle());
    return row ? shipmentWarehouse(row.shipment_id) : null;
  },
  integrations: async (id) => {
    const row = unwrap(await supabase.from("warehouse_integration_events").select("entity_id").eq("id", id).maybeSingle());
    return row ? shipmentWarehouse(row.entity_id) : null;
  },
};

const STORAGE_RECORDS = {
  zones: (id) => rpcWarehouse("zone_warehouse", "p_zone_id", id),
  racks: (id) => rpcWarehouse("rack_warehouse", "p_rack_id", id),
  locations: (id) => rpcWarehouse("location_warehouse", "p_location_id", id),
};

async function pathWarehouse(path) {
  const [first, second, third] = path.split("/").filter(Boolean);
  if (PATH_RECORDS[first] && isUuid(second)) return PATH_RECORDS[first](second);
  if (first === "storage" && STORAGE_RECORDS[second] && isUuid(third)) return STORAGE_RECORDS[second](third);
  return undefined;
}

const LOCATION_KEYS = ["fromLocationId", "toLocationId", "locationId", "storageLocationId", "excludeLocationId"];

// Location, zone and rack ids in a request body.
function bodyReferences(body) {
  if (!body || typeof body !== "object") return [];
  const refs = [];
  for (const key of LOCATION_KEYS) if (isUuid(body[key])) refs.push(["locations", body[key]]);
  if (isUuid(body.zoneId)) refs.push(["zones", body.zoneId]);
  if (isUuid(body.rackId)) refs.push(["racks", body.rackId]);
  for (const line of Array.isArray(body.restock) ? body.restock : []) {
    if (isUuid(line?.locationId)) refs.push(["locations", line.locationId]);
  }
  return refs;
}

async function warehouseScope(req, _res, next) {
  const own = req.user.warehouseId;
  if (!own) throw new HttpError(403, "Your organization has no warehouse");

  const requested = [req.query?.warehouseId, req.body?.warehouseId].filter((v) => v !== undefined && v !== null && v !== "");
  if (requested.some((v) => v !== own)) throw notFound();

  const owners = await Promise.all([
    pathWarehouse(req.path),
    ...bodyReferences(req.body).map(([kind, id]) => STORAGE_RECORDS[kind](id)),
  ]);
  // The record in the path must exist and be this warehouse's (an order with
  // no warehouse belongs to none). Ids in the body that match nothing are left
  // to the route's own validation.
  if (owners[0] === null || owners.some((owner) => owner && owner !== own)) throw notFound();

  runInScope({ warehouseId: own }, next);
}

module.exports = { warehouseScope };
