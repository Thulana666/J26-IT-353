// Supabase queries shared by the warehouse routes (service-role client).

const supabase = require("../config/supabase");
const { HttpError, unwrap } = require("./errors");
const { toLocation, toStockItem } = require("./mappers");
const { toCarton } = require("./dimensions");
const { scopedWarehouseId } = require("../platform/request-scope");

// PostgREST returns at most 1000 rows per request.
const PAGE_SIZE = 1000;

// Runs a query page by page. buildQuery() must return a fresh, stably
// ordered query each time.
async function fetchAll(buildQuery) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const data = unwrap(await buildQuery().range(from, from + PAGE_SIZE - 1));
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

const naturalCompare = new Intl.Collator("en", { numeric: true }).compare;
const byLocationCode = (a, b) =>
  naturalCompare(a.warehouseCode, b.warehouseCode) ||
  naturalCompare(a.zoneCode, b.zoneCode) ||
  naturalCompare(a.code ?? a.locationCode, b.code ?? b.locationCode);

// "*" rather than a column list: the app keeps working, without
// measurements, until 20261225000000_warehouse_physical_dimensions.sql is applied.
const WAREHOUSE_SELECT = "*, location:locations(id, name, location_type)";

const MEDICINE_SELECT = "*, category:medicine_categories(id, name)";

const BATCH_SELECT =
  `id, batch_number, manufacturing_date, expiry_date, supplier, status, notes, created_at, medicine_id, medicine:medicines(${MEDICINE_SELECT})`;

const MOVEMENT_SELECT =
  "id, batch_id, movement_type, quantity, from_location_id, to_location_id, performed_by, performed_via, " +
  "fefo_compliant, fefo_override_reason, reference, notes, created_at, " +
  "batch:batches(batch_number, expiry_date, medicine:medicines(name, strength))";

// Inside a warehouse user's request (platform/request-scope.js) every reader
// below returns that warehouse's rows only; another warehouse's id finds nothing.
async function getWarehouses() {
  let query = supabase.from("warehouses").select(WAREHOUSE_SELECT).order("code");
  const scoped = scopedWarehouseId();
  if (scoped) query = query.eq("id", scoped);
  return unwrap(await query);
}

async function getWarehouse(id) {
  const scoped = scopedWarehouseId();
  if (scoped && id !== scoped) throw new HttpError(404, "Warehouse not found");
  const row = unwrap(await supabase.from("warehouses").select(WAREHOUSE_SELECT).eq("id", id).maybeSingle());
  if (!row) throw new HttpError(404, "Warehouse not found");
  return row;
}

// The warehouse to filter by: the request's scope wins; asking for another
// warehouse inside a scope yields NO_WAREHOUSE (matches nothing).
const NO_WAREHOUSE = "00000000-0000-0000-0000-000000000000";
function warehouseFilter(warehouseId) {
  const scoped = scopedWarehouseId();
  if (!scoped) return warehouseId;
  return warehouseId && warehouseId !== scoped ? NO_WAREHOUSE : scoped;
}

async function getMedicine(id) {
  const row = unwrap(await supabase.from("medicines").select(MEDICINE_SELECT).eq("id", id).maybeSingle());
  if (!row) throw new HttpError(404, "Medicine not found");
  return row;
}

async function getBatch(id) {
  const row = unwrap(await supabase.from("batches").select(BATCH_SELECT).eq("id", id).maybeSingle());
  if (!row) throw new HttpError(404, "Batch not found");
  return row;
}

async function getLocations({ warehouseId } = {}) {
  warehouseId = warehouseFilter(warehouseId);
  const rows = await fetchAll(() => {
    let query = supabase.from("storage_location_overview").select("*").order("storage_location_id");
    if (warehouseId) query = query.eq("warehouse_id", warehouseId);
    return query;
  });
  return rows.map(toLocation).sort(byLocationCode);
}

async function getLocation(id) {
  const row = unwrap(
    await supabase.from("storage_location_overview").select("*").eq("storage_location_id", id).maybeSingle()
  );
  const scoped = scopedWarehouseId();
  if (!row || (scoped && row.warehouse_id !== scoped)) throw new HttpError(404, "Storage location not found");
  return toLocation(row);
}

async function getStock({ warehouseId, medicineId, batchId } = {}) {
  warehouseId = warehouseFilter(warehouseId);
  const rows = await fetchAll(() => {
    let query = supabase.from("warehouse_stock_overview").select("*").order("stock_id");
    if (warehouseId) query = query.eq("warehouse_id", warehouseId);
    if (medicineId) query = query.eq("medicine_id", medicineId);
    if (batchId) query = query.eq("batch_id", batchId);
    return query;
  });
  return rows.map(toStockItem).sort(byLocationCode);
}

// medicine id -> its carton, or null when it is not measured.
async function getCartons() {
  const rows = await fetchAll(() => supabase.from("medicines").select("*").order("id"));
  return new Map(rows.map((row) => [row.id, toCarton(row)]));
}

// location id -> row of warehouse_physical_overview(). Empty until the
// migration that adds the function is applied (every location then shows as
// not measured).
async function getPhysicalOverview(warehouseId) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .rpc("warehouse_physical_overview", { p_warehouse_id: warehouseId })
      .order("storage_location_id")
      .range(from, from + PAGE_SIZE - 1);
    if (error?.code === "PGRST202") break;
    const page = unwrap({ data, error }) ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return new Map(rows.map((row) => [row.storage_location_id, row]));
}

// Records a configuration change in the shared audit log. Stock movements and
// measurement changes are recorded inside the database functions.
async function audit(req, { action, entityType, entityId = null, details = {} }) {
  const { error } = await supabase.from("audit_logs").insert({
    actor_id: req.user.id,
    actor_role: req.user.orgRole ?? req.user.platformRole,
    organization_id: req.user.organization?.id ?? null,
    module: "warehouse",
    action,
    entity_type: entityType,
    entity_id: entityId,
    details,
  });
  if (error) console.error(`[warehouse] audit log failed: ${error.message}`);
}

// user id -> display name (full name, else email).
async function getPeopleNames(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const rows = unwrap(await supabase.from("profiles").select("id, full_name, email").in("id", unique));
  return new Map(rows.map((row) => [row.id, row.full_name || row.email]));
}

// Calls a database function and returns its result.
async function rpc(name, params) {
  const data = unwrap(await supabase.rpc(name, params));
  return Array.isArray(data) && data.length === 1 ? data[0] : data;
}

// The only way stock changes; see record_inventory_movement() in the migrations.
async function callMovementFunction(input, { userId, today, fefoCompliant = null, overrideReason = null, performedVia }) {
  const data = unwrap(
    await supabase.rpc("record_inventory_movement", {
      p_batch_id: input.batchId,
      p_movement_type: input.movementType,
      p_quantity: input.quantity,
      p_from_location_id: input.fromLocationId ?? null,
      p_to_location_id: input.toLocationId ?? null,
      p_performed_by: userId ?? null,
      p_performed_via: performedVia ?? input.performedVia ?? "manual",
      p_fefo_compliant: fefoCompliant,
      p_fefo_override_reason: overrideReason,
      p_reference: input.reference ?? null,
      p_notes: input.notes ?? null,
      p_today: today,
      p_pick_id: input.pickId ?? null,
      // A repeated id (double click, retry) returns the first movement.
      p_client_request_id: input.clientRequestId ?? null,
    })
  );
  return Array.isArray(data) ? data[0] : data;
}

module.exports = {
  supabase,
  fetchAll,
  naturalCompare,
  byLocationCode,
  WAREHOUSE_SELECT,
  MEDICINE_SELECT,
  BATCH_SELECT,
  MOVEMENT_SELECT,
  getWarehouses,
  getWarehouse,
  getMedicine,
  getBatch,
  getLocations,
  getLocation,
  getStock,
  warehouseFilter,
  getCartons,
  getPhysicalOverview,
  audit,
  getPeopleNames,
  rpc,
  callMovementFunction,
};
