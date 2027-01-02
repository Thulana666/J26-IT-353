// Physical dimensions: the carton of a medicine and the shelf of a location.
//
// Profiles and presets only suggest values. A medicine and a location keep
// their own copy, so editing a profile or preset changes neither. Whether
// cartons fit is decided by the Python service (recommendations) and by
// warehouse_location_fit() in the database (final guard); nothing is
// calculated here.

const { rules, fieldError } = require("./validation");

const CM = { min: 1, max: 5000 };
const CARTON_KG = { min: 0.01, max: 5000 };
const LOAD_KG = { min: 1, max: 100_000 };
const CLEARANCE_CM = { min: 0, max: 500 };

const toNumber = (value) => (value == null ? null : Number(value));

// Row of medicines -> its carton, or null when it is not measured.
function toCarton(row) {
  if (row?.carton_length_cm == null) return null;
  return {
    profileId: row.carton_profile_id,
    lengthCm: toNumber(row.carton_length_cm),
    widthCm: toNumber(row.carton_width_cm),
    heightCm: toNumber(row.carton_height_cm),
    weightKg: toNumber(row.carton_weight_kg),
    uprightOnly: row.upright_only,
  };
}

// Row of storage_location_overview -> its shelf, or null when it is not measured.
function toShelf(row) {
  if (row?.usable_length_cm == null) return null;
  return {
    presetId: row.shelf_preset_id,
    lengthCm: toNumber(row.usable_length_cm),
    widthCm: toNumber(row.usable_width_cm),
    heightCm: toNumber(row.usable_height_cm),
    maxLoadKg: toNumber(row.max_load_kg),
    clearanceCm: toNumber(row.clearance_cm),
    // demo | preset | custom | verified
    source: row.measurement_source,
  };
}

function toCartonProfile(row) {
  return {
    id: row.id,
    name: row.profile_name,
    lengthCm: toNumber(row.length_cm),
    widthCm: toNumber(row.width_cm),
    heightCm: toNumber(row.height_cm),
    weightKg: toNumber(row.gross_weight_kg),
    uprightOnly: row.orientation_restriction === "upright_only",
    packagingCategory: row.packaging_category,
    description: row.description,
    isExample: row.is_example,
    isActive: row.is_active,
  };
}

function toShelfPreset(row) {
  return {
    id: row.id,
    name: row.preset_name,
    lengthCm: toNumber(row.length_cm),
    widthCm: toNumber(row.width_cm),
    heightCm: toNumber(row.height_cm),
    maxLoadKg: toNumber(row.max_load_kg),
    clearanceCm: toNumber(row.clearance_cm),
    storageCategory: row.storage_category,
    description: row.description,
    isExample: row.is_example,
    isActive: row.is_active,
  };
}

// `row` of warehouse_physical_overview() for a location (undefined when there
// is none) -> what the storage pages show.
//   not_configured  the location has no measurements
//   not_validated   some stock there has no carton size: the figures are too low
//   exceeded        the stock does not fit the measurements
//   validated       everything stored there is checked and fits
function toPhysical(shelf, row) {
  if (!shelf) return { status: "not_configured", missing: ["location"], loadKg: null, loadPct: null, spacePct: null, freeLengthCm: null, remaining: [] };
  const usedLengthCm = toNumber(row?.used_length_cm) ?? 0;
  const loadKg = toNumber(row?.load_kg) ?? 0;
  const missing = row?.missing ?? [];
  return {
    status: row?.stock_fits === false ? "exceeded" : missing.length ? "not_validated" : "validated",
    missing,
    loadKg,
    loadPct: Math.round((loadKg / shelf.maxLoadKg) * 100),
    // Share of the shelf length taken by the stock (packing rules above).
    spacePct: Math.round((usedLengthCm / shelf.lengthCm) * 100),
    freeLengthCm: Math.max(shelf.lengthCm - usedLengthCm, 0),
    // [{ medicineId, remainingUnits }] for the medicines stored there.
    remaining: row?.remaining ?? [],
  };
}

const CARTON_FIELDS = {
  cartonProfileId: rules.uuid({ nullable: true }),
  cartonLengthCm: rules.number(CM),
  cartonWidthCm: rules.number(CM),
  cartonHeightCm: rules.number(CM),
  cartonWeightKg: rules.number(CARTON_KG),
  uprightOnly: rules.bool(),
};

const SHELF_FIELDS = {
  shelfPresetId: rules.uuid({ nullable: true }),
  usableLengthCm: rules.number(CM),
  usableWidthCm: rules.number(CM),
  usableHeightCm: rules.number(CM),
  maxLoadKg: rules.number(LOAD_KG),
  clearanceCm: rules.number(CLEARANCE_CM),
  verified: rules.bool({ default: false }),
};

function requireAll(values, names) {
  for (const [key, field] of Object.entries(names)) {
    if (values[key] == null) throw fieldError(field, "is required (all measurements are needed together)");
  }
}

function checkClearance(heightCm, clearanceCm) {
  if (clearanceCm >= heightCm) throw fieldError("clearanceCm", "must be smaller than the height");
}

// The carton to save: the values given, else the profile's, else the current
// ones. null: nothing about a carton was sent.
function resolveCarton(values, profile, current = null) {
  if (!profile && Object.keys(CARTON_FIELDS).every((field) => values[field] == null)) return null;
  const from = profile ?? current;
  const carton = {
    // null clears the reference; leaving it out keeps the current one.
    profileId: values.cartonProfileId === undefined ? current?.profileId ?? null : values.cartonProfileId,
    lengthCm: values.cartonLengthCm ?? from?.lengthCm,
    widthCm: values.cartonWidthCm ?? from?.widthCm,
    heightCm: values.cartonHeightCm ?? from?.heightCm,
    weightKg: values.cartonWeightKg ?? from?.weightKg,
    uprightOnly: values.uprightOnly ?? from?.uprightOnly ?? false,
  };
  requireAll(carton, { lengthCm: "cartonLengthCm", widthCm: "cartonWidthCm", heightCm: "cartonHeightCm", weightKg: "cartonWeightKg" });
  return carton;
}

// The same for the shelf of a location. Taking a preset is not a measurement:
// only `verified` marks the values as measured on site.
function resolveShelf(values, preset, current = null) {
  const { verified, ...sent } = values;
  if (!preset && !(verified && current) && Object.keys(SHELF_FIELDS).every((field) => sent[field] == null)) return null;
  const from = preset ?? current;
  const shelf = {
    presetId: values.shelfPresetId === undefined ? current?.presetId ?? null : values.shelfPresetId,
    lengthCm: values.usableLengthCm ?? from?.lengthCm,
    widthCm: values.usableWidthCm ?? from?.widthCm,
    heightCm: values.usableHeightCm ?? from?.heightCm,
    maxLoadKg: values.maxLoadKg ?? from?.maxLoadKg,
    clearanceCm: values.clearanceCm ?? from?.clearanceCm ?? 0,
  };
  requireAll(shelf, { lengthCm: "usableLengthCm", widthCm: "usableWidthCm", heightCm: "usableHeightCm", maxLoadKg: "maxLoadKg" });
  checkClearance(shelf.heightCm, shelf.clearanceCm);
  const asPreset = preset && ["lengthCm", "widthCm", "heightCm", "maxLoadKg", "clearanceCm"].every((key) => shelf[key] === preset[key]);
  shelf.source = verified ? "verified" : asPreset ? "preset" : "custom";
  return shelf;
}

module.exports = {
  CM,
  CARTON_KG,
  LOAD_KG,
  CLEARANCE_CM,
  CARTON_FIELDS,
  SHELF_FIELDS,
  toCarton,
  toShelf,
  toCartonProfile,
  toShelfPreset,
  toPhysical,
  checkClearance,
  resolveCarton,
  resolveShelf,
};
