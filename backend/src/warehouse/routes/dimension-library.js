// Carton Dimension Profiles and Storage Dimension Presets: two lists of
// suggested sizes with the same endpoints.
//
//   GET /        the list
//   POST /       add one (duplicating is adding a copy with a new name)
//   PATCH /:id   edit, activate or deactivate
//
// Medicines and locations keep their own values, so nothing here changes them.
// There is no delete: deactivate an entry to stop offering it.

const express = require("express");
const store = require("../store");
const { HttpError, unwrap } = require("../errors");
const { rules, validate, toColumns } = require("../validation");
const { requireCatalogueEditor, requireStaff, requireWarehouseManager } = require("../auth");
const { PACKAGING_CATEGORIES, STORAGE_CATEGORIES } = require("../constants");
const { CM, CARTON_KG, LOAD_KG, CLEARANCE_CM, checkClearance, toCartonProfile, toShelfPreset } = require("../dimensions");

function libraryRouter({ table, nameColumn, columns, schema, toItem, check, itemKey, listKey, entityType, reader, editor }) {
  const router = express.Router();
  const { supabase } = store;

  router.get("/", reader, async (_req, res) => {
    const rows = unwrap(await supabase.from(table).select("*").order(nameColumn));
    // The starting examples first, smallest to largest.
    const volume = (item) => item.lengthCm * item.widthCm * item.heightCm;
    const items = rows.map(toItem).sort((a, b) => b.isExample - a.isExample || volume(a) - volume(b));
    res.json({ [listKey]: items });
  });

  router.post("/", editor, async (req, res) => {
    const values = validate(req.body, schema(true));
    check?.(values);
    const item = toItem(unwrap(await supabase.from(table).insert(toColumns(values, columns)).select("*").single()));
    await store.audit(req, { action: `${entityType}.created`, entityType, entityId: item.id, details: item });
    res.status(201).json({ [itemKey]: item });
  });

  router.patch("/:id", editor, async (req, res) => {
    const { id } = validate(req.params, { id: rules.uuid({ required: true }) });
    const values = validate(req.body, schema(false));
    if (Object.keys(values).length === 0) throw new HttpError(400, "Nothing to update");
    const row = unwrap(await supabase.from(table).select("*").eq("id", id).maybeSingle());
    if (!row) throw new HttpError(404, "Not found");
    const before = toItem(row);
    check?.({ ...before, ...values });
    const item = toItem(unwrap(await supabase.from(table).update(toColumns(values, columns)).eq("id", id).select("*").single()));
    await store.audit(req, { action: `${entityType}.updated`, entityType, entityId: id, details: { before, after: item } });
    res.json({ [itemKey]: item });
  });

  return router;
}

// "/api/medicines/carton-profiles": part of the shared medicine catalogue.
const cartonProfiles = libraryRouter({
  table: "carton_dimension_profiles",
  nameColumn: "profile_name",
  columns: {
    name: "profile_name", lengthCm: "length_cm", widthCm: "width_cm", heightCm: "height_cm", weightKg: "gross_weight_kg",
    orientationRestriction: "orientation_restriction", packagingCategory: "packaging_category", description: "description",
    isActive: "is_active",
  },
  schema: (creating) => ({
    name: rules.string({ required: creating, max: 80 }),
    lengthCm: rules.number({ ...CM, required: creating }),
    widthCm: rules.number({ ...CM, required: creating }),
    heightCm: rules.number({ ...CM, required: creating }),
    weightKg: rules.number({ ...CARTON_KG, required: creating }),
    orientationRestriction: rules.oneOf(["none", "upright_only"]),
    packagingCategory: rules.oneOf(PACKAGING_CATEGORIES),
    description: rules.string({ max: 300, nullable: true }),
    isActive: rules.bool(),
  }),
  toItem: toCartonProfile,
  itemKey: "profile",
  listKey: "profiles",
  entityType: "carton_profile",
  reader: requireStaff,
  editor: requireCatalogueEditor,
});

// "/api/warehouse/storage/presets"
const shelfPresets = libraryRouter({
  table: "shelf_dimension_presets",
  nameColumn: "preset_name",
  columns: {
    name: "preset_name", lengthCm: "length_cm", widthCm: "width_cm", heightCm: "height_cm", maxLoadKg: "max_load_kg",
    clearanceCm: "clearance_cm", storageCategory: "storage_category", description: "description", isActive: "is_active",
  },
  schema: (creating) => ({
    name: rules.string({ required: creating, max: 80 }),
    lengthCm: rules.number({ ...CM, required: creating }),
    widthCm: rules.number({ ...CM, required: creating }),
    heightCm: rules.number({ ...CM, required: creating }),
    maxLoadKg: rules.number({ ...LOAD_KG, required: creating }),
    clearanceCm: rules.number({ ...CLEARANCE_CM, ...(creating && { default: 0 }) }),
    storageCategory: rules.oneOf(STORAGE_CATEGORIES),
    description: rules.string({ max: 300, nullable: true }),
    isActive: rules.bool(),
  }),
  check: (values) => checkClearance(values.heightCm, values.clearanceCm),
  toItem: toShelfPreset,
  itemKey: "preset",
  listKey: "presets",
  entityType: "shelf_preset",
  reader: requireStaff,
  editor: requireWarehouseManager,
});

module.exports = { cartonProfiles, shelfPresets };
