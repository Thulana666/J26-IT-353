// /api/medicines - shared medicine master data.

const express = require("express");
const store = require("../store");
const { HttpError, unwrap } = require("../errors");
const { rules, validate, fieldError, toColumns } = require("../validation");
const { requireCatalogueEditor, requireStaff } = require("../auth");
const { toMedicine } = require("../mappers");
const { STORAGE_CONDITIONS } = require("../constants");
const { CARTON_FIELDS, resolveCarton, toCartonProfile } = require("../dimensions");
const { cartonProfiles } = require("./dimension-library");

const router = express.Router();
const { supabase } = store;

const COLUMNS = {
  name: "name",
  genericName: "generic_name",
  medicineCategoryId: "medicine_category_id",
  dosageForm: "dosage_form",
  strength: "strength",
  unit: "unit",
  storageCondition: "storage_condition",
  isControlled: "is_controlled",
  isActive: "is_active",
};

function medicineSchema(creating) {
  return {
    name: rules.string({ required: creating, max: 200 }),
    genericName: rules.string({ max: 200, nullable: true }),
    medicineCategoryId: rules.uuid({ nullable: true }),
    dosageForm: rules.string({ max: 80, nullable: true }),
    strength: rules.string({ max: 80, nullable: true }),
    unit: rules.string({ max: 40 }),
    storageCondition: rules.oneOf(STORAGE_CONDITIONS),
    isControlled: rules.bool(),
    isActive: rules.bool(),
  };
}

// /api/medicines/carton-profiles - suggested carton sizes.
router.use("/carton-profiles", cartonProfiles);

// The profile chosen for a medicine. A profile that is no longer active is
// only accepted when the medicine already uses it.
async function chosenProfile(id, currentId) {
  if (!id) return null;
  const row = unwrap(await supabase.from("carton_dimension_profiles").select("*").eq("id", id).maybeSingle());
  if (!row) throw fieldError("cartonProfileId", "does not exist");
  if (!row.is_active && id !== currentId) throw fieldError("cartonProfileId", "is inactive");
  return toCartonProfile(row);
}

// GET /api/medicines?q=&active=
router.get("/", requireStaff, async (req, res) => {
  const { q, active } = validate(req.query, { q: rules.string({ max: 100 }), active: rules.bool() });
  const rows = await store.fetchAll(() => supabase.from("medicines").select(store.MEDICINE_SELECT).order("id"));
  const needle = q?.toLowerCase();
  const medicines = rows
    .map(toMedicine)
    .filter((m) => active === undefined || m.isActive === active)
    .filter((m) => !needle || m.name.toLowerCase().includes(needle) || m.genericName?.toLowerCase().includes(needle))
    .sort((a, b) => store.naturalCompare(a.name, b.name) || store.naturalCompare(a.strength ?? "", b.strength ?? ""));
  res.json({ medicines });
});

// GET /api/medicines/categories - Component 1's medicine categories, for forms.
router.get("/categories", requireStaff, async (_req, res) => {
  const rows = unwrap(await supabase.from("medicine_categories").select("id, name").order("name"));
  res.json({ categories: rows });
});

router.get("/:id", requireStaff, async (req, res) => {
  const { id } = validate(req.params, { id: rules.uuid({ required: true }) });
  res.json({ medicine: toMedicine(await store.getMedicine(id)) });
});

router.post("/", requireCatalogueEditor, async (req, res) => {
  const values = validate(req.body, medicineSchema(true));
  const cartonValues = validate(req.body, CARTON_FIELDS);
  const carton = resolveCarton(cartonValues, await chosenProfile(cartonValues.cartonProfileId));
  const row = unwrap(
    await supabase
      .from("medicines")
      .insert({
        ...toColumns(values, COLUMNS),
        ...(carton && {
          carton_profile_id: carton.profileId,
          carton_length_cm: carton.lengthCm,
          carton_width_cm: carton.widthCm,
          carton_height_cm: carton.heightCm,
          carton_weight_kg: carton.weightKg,
          upright_only: carton.uprightOnly,
        }),
      })
      .select(store.MEDICINE_SELECT)
      .single()
  );
  res.status(201).json({ medicine: toMedicine(row) });
});

router.patch("/:id", requireCatalogueEditor, async (req, res) => {
  const { id } = validate(req.params, { id: rules.uuid({ required: true }) });
  const values = validate(req.body, medicineSchema(false));
  if (Object.keys(values).length === 0) throw new HttpError(400, "Nothing to update");
  const row = unwrap(
    await supabase.from("medicines").update(toColumns(values, COLUMNS)).eq("id", id).select(store.MEDICINE_SELECT).maybeSingle()
  );
  if (!row) throw new HttpError(404, "Medicine not found");
  res.json({ medicine: toMedicine(row) });
});

// PUT /api/medicines/:id/carton - the medicine's own carton size and weight,
// from a profile, typed in, or a profile with some values changed. Refused by
// the database when stock would no longer fit where it is stored.
router.put("/:id/carton", requireCatalogueEditor, async (req, res) => {
  const { id } = validate(req.params, { id: rules.uuid({ required: true }) });
  const values = validate(req.body, { ...CARTON_FIELDS, confirmed: rules.bool({ default: false }) });
  const { confirmed, ...cartonValues } = values;
  const current = toMedicine(await store.getMedicine(id));
  const carton = resolveCarton(
    cartonValues,
    await chosenProfile(cartonValues.cartonProfileId, current.carton?.profileId),
    current.carton
  );
  if (!carton) throw new HttpError(400, "Choose a carton profile or enter the carton size and weight");
  if (!confirmed) {
    const stock = unwrap(await supabase.from("warehouse_stock_overview").select("stock_id").eq("medicine_id", id).limit(1));
    if (stock.length) {
      throw new HttpError(409, `${current.name} is in stock. Confirm that the change applies to the cartons already stored.`, {
        needsConfirmation: true,
      });
    }
  }
  await store.rpc("warehouse_set_medicine_carton", {
    p_medicine_id: id,
    p_length_cm: carton.lengthCm,
    p_width_cm: carton.widthCm,
    p_height_cm: carton.heightCm,
    p_weight_kg: carton.weightKg,
    p_upright_only: carton.uprightOnly,
    p_profile_id: carton.profileId,
    p_warehouse_id: req.user.warehouseId,
    p_actor: req.user.id,
    p_actor_role: req.user.orgRole ?? req.user.platformRole,
  });
  res.json({ medicine: toMedicine(await store.getMedicine(id)) });
});

module.exports = router;
