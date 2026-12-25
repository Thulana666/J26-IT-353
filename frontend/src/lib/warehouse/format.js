// Labels and formatting for the warehouse pages (Component 3).

export const EXPIRY_LABELS = {
  expired: "Expired",
  critical: "Critical",
  near_expiry: "Near expiry",
  ok: "OK",
};

export const MOVEMENT_LABELS = {
  receive: "Receive",
  transfer: "Transfer",
  dispatch: "Dispatch",
  adjustment: "Adjustment",
  disposal: "Disposal",
};

export const STORAGE_LABELS = {
  ambient: "Ambient 15–30 °C",
  cool: "Cool 8–15 °C",
  refrigerated: "Refrigerated 2–8 °C",
  frozen: "Frozen ≤ −15 °C",
};

export const VIA_LABELS = { manual: "Form", qr_scan: "QR scan", system: "System" };

// Warehouse stages of a pharmacy order (backend/src/warehouse/fulfilment.js).
export const ORDER_STAGE_LABELS = {
  pending: "Pending",
  processing: "Processing",
  ready: "Ready to dispatch",
  in_transit: "In transit",
  received: "Received",
  cancelled: "Cancelled",
};

export const PICK_STATUS_LABELS = { reserved: "Reserved", picked: "Picked", dispatched: "Dispatched", released: "Released" };

export const DISCREPANCY_TYPE_LABELS = {
  missing: "Missing",
  excess: "Excess",
  damaged: "Damaged",
  incorrect_item: "Incorrect item",
  incorrect_batch: "Incorrect batch",
  expired: "Expired",
  other: "Other",
};

export const RETURN_REASON_LABELS = {
  expired: "Expired",
  near_expiry: "Near expiry",
  damaged: "Damaged",
  recalled: "Recalled",
  overstock: "Overstock",
  incorrect_item: "Incorrect item",
  other: "Other",
};

export const ROLE_LABELS = {
  admin: "Admin",
  warehouse_staff: "Warehouse staff",
  pharmacy_staff: "Pharmacy staff",
  user: "User (no access)",
};

export const SCAN_RESULT_LABELS = {
  ok: "Verified",
  invalid: "Invalid code",
  not_found: "Unknown code",
  inactive: "Deactivated label",
  batch_mismatch: "Wrong batch",
  location_mismatch: "Wrong location",
};

// Where a location's measurements come from. Only "verified" means that
// somebody measured the shelf.
export const MEASUREMENT_SOURCE_LABELS = {
  demo: "Demo measurements",
  preset: "From a preset, not measured",
  custom: "Entered by hand, not verified",
  verified: "Verified on site",
};
export const DEMO_MEASUREMENTS_NOTE = "Demo measurements – replace with verified warehouse measurements.";

export const PHYSICAL_STATUS_LABELS = {
  validated: "Physically checked",
  not_validated: "Not fully checked",
  exceeded: "Stock does not fit",
  not_configured: "No measurements",
};

// What stops a location from being physically checked.
export const MISSING_MEASUREMENT_LABELS = {
  location: "the shelf is not measured",
  carton: "this medicine's carton is not measured",
  stock: "some stock on the shelf has no carton size",
};

export const PACKAGING_CATEGORY_LABELS = {
  standard: "Standard",
  bulk: "Bulk",
  cold_chain: "Cold chain",
  fragile: "Fragile",
  other: "Other",
};

export const STORAGE_CATEGORY_LABELS = {
  general: "General",
  heavy_duty: "Heavy duty",
  cold_storage: "Cold storage",
  secure: "Secure",
  other: "Other",
};

export const toOptions = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));

export function dimensionsLabel({ lengthCm, widthCm, heightCm }) {
  return `${lengthCm} × ${widthCm} × ${heightCm} cm`;
}

export const cartonSummary = (carton) => `${dimensionsLabel(carton)}, ${carton.weightKg} kg`;
export const shelfSummary = (shelf) => `${dimensionsLabel(shelf)}, ${shelf.maxLoadKg} kg`;

const FIELD_LABELS = {
  batchId: "Batch",
  medicineId: "Medicine",
  batchNumber: "Batch number",
  manufacturingDate: "Manufacturing date",
  expiryDate: "Expiry date",
  quantity: "Quantity",
  fromLocationId: "Source location",
  toLocationId: "Destination",
  warehouseId: "Warehouse",
  notes: "Reason / notes",
  reference: "Reference",
  fefoOverrideReason: "FEFO override reason",
  nearExpiryDays: "Near-expiry threshold",
  criticalExpiryDays: "Critical threshold",
  status: "Status",
  name: "Name",
  code: "Code",
  capacityUnits: "Capacity",
  lengthCm: "Length",
  widthCm: "Width",
  heightCm: "Height",
  weightKg: "Gross weight",
  cartonProfileId: "Carton profile",
  cartonLengthCm: "Carton length",
  cartonWidthCm: "Carton width",
  cartonHeightCm: "Carton height",
  cartonWeightKg: "Carton weight",
  shelfPresetId: "Preset",
  usableLengthCm: "Usable length",
  usableWidthCm: "Usable width",
  usableHeightCm: "Usable height",
  maxLoadKg: "Maximum load",
  clearanceCm: "Clearance",
};

export function fieldLabel(field) {
  return FIELD_LABELS[field] ?? field;
}

export function medicineLabel({ name, medicineName, strength }) {
  const base = name ?? medicineName ?? "Unknown medicine";
  return strength ? `${base} ${strength}` : base;
}

export function daysLabel(days) {
  if (days < 0) return `expired ${-days} d ago`;
  if (days === 0) return "expires today";
  return `${days} d left`;
}

export function formatDateTime(value) {
  return new Date(value).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// "SAMPLE-CMB · A · A01-L2-P1"
export function locationPath({ warehouseCode, zoneCode, code, locationCode }) {
  return [warehouseCode, zoneCode, code ?? locationCode].filter(Boolean).join(" · ");
}
