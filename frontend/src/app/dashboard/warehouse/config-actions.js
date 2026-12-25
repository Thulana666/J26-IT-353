"use server";

import { warehouseApi } from "@/lib/warehouse/api";
import { checked, failure, refreshWarehouse, text } from "@/lib/warehouse/action-helpers";

// "true" / "false" from an "Unchanged / Yes / No" select; undefined leaves the field as it is.
const choice = (formData, key) => {
  const value = text(formData, key);
  return value === "true" ? true : value === "false" ? false : undefined;
};

// Shipping carton of a medicine. Left out completely when nothing was filled in.
function cartonValues(formData) {
  const profileId = text(formData, "cartonProfileId");
  const values = {
    cartonLengthCm: text(formData, "cartonLengthCm"),
    cartonWidthCm: text(formData, "cartonWidthCm"),
    cartonHeightCm: text(formData, "cartonHeightCm"),
    cartonWeightKg: text(formData, "cartonWeightKg"),
  };
  if (!profileId && Object.values(values).every((value) => value === undefined)) return {};
  return { ...values, cartonProfileId: profileId ?? null, uprightOnly: checked(formData, "uprightOnly") };
}

// Usable space of a location; the select says "custom" for typed-in values.
function shelfValues(formData) {
  const choice = text(formData, "shelfPresetId");
  if (!choice) return {};
  return {
    shelfPresetId: choice === "custom" ? null : choice,
    usableLengthCm: text(formData, "usableLengthCm"),
    usableWidthCm: text(formData, "usableWidthCm"),
    usableHeightCm: text(formData, "usableHeightCm"),
    maxLoadKg: text(formData, "maxLoadKg"),
    clearanceCm: text(formData, "clearanceCm"),
    verified: checked(formData, "verified"),
  };
}

// Admin actions: warehouse structure, medicines, dimensions and staff access.
// The backend rejects every one of them for non-admins.

async function run(path, method, body, message) {
  try {
    const result = await warehouseApi(path, { method, body });
    refreshWarehouse();
    return { ok: true, message: typeof message === "function" ? message(result) : message };
  } catch (error) {
    return failure(error);
  }
}

export async function createWarehouseAction(_previous, formData) {
  return run("/warehouse/warehouses", "POST", {
    code: text(formData, "code"),
    name: text(formData, "name"),
    address: text(formData, "address"),
  }, (r) => `Warehouse ${r.warehouse.code} created.`);
}

export async function updateWarehouseAction(_previous, formData) {
  return run(`/warehouse/warehouses/${text(formData, "warehouseId")}`, "PATCH", {
    name: text(formData, "name"),
    address: text(formData, "address") ?? null,
    isActive: checked(formData, "isActive"),
    physicalValidation: text(formData, "physicalValidation"),
  }, "Warehouse saved.");
}

export async function createZoneAction(_previous, formData) {
  return run("/warehouse/storage/zones", "POST", {
    warehouseId: text(formData, "warehouseId"),
    code: text(formData, "code"),
    name: text(formData, "name"),
    zoneType: text(formData, "zoneType"),
    storageCondition: text(formData, "storageCondition"),
    minTempC: text(formData, "minTempC"),
    maxTempC: text(formData, "maxTempC"),
    isSecure: checked(formData, "isSecure"),
  }, (r) => `Zone ${r.zone.code} created.`);
}

export async function createRackAction(_previous, formData) {
  return run("/warehouse/storage/racks", "POST", {
    zoneId: text(formData, "zoneId"),
    code: text(formData, "code"),
    distanceToDispatchM: text(formData, "distanceToDispatchM"),
  }, (r) => `Rack ${r.rack.code} created.`);
}

export async function createLocationAction(_previous, formData) {
  return run("/warehouse/storage/locations", "POST", {
    rackId: text(formData, "rackId"),
    code: text(formData, "code"),
    level: text(formData, "level"),
    capacityUnits: text(formData, "capacityUnits"),
    accessibility: text(formData, "accessibility"),
    ...shelfValues(formData),
  }, (r) => `Location ${r.location.code} created.`);
}

export async function updateLocationMeasurementsAction(_previous, formData) {
  return run(`/warehouse/storage/locations/${text(formData, "locationId")}/measurements`, "PUT", {
    ...shelfValues(formData),
    confirmed: checked(formData, "confirmed"),
  }, (r) => `Measurements of ${r.location.code} saved.`);
}

export async function updateLocationAction(_previous, formData) {
  return run(`/warehouse/storage/locations/${text(formData, "locationId")}`, "PATCH", {
    capacityUnits: text(formData, "capacityUnits"),
    accessibility: text(formData, "accessibility"),
    isActive: choice(formData, "isActive"),
  }, (r) => `Location ${r.location.code} saved.`);
}

export async function createMedicineAction(_previous, formData) {
  return run("/medicines", "POST", {
    name: text(formData, "name"),
    genericName: text(formData, "genericName"),
    medicineCategoryId: text(formData, "medicineCategoryId"),
    dosageForm: text(formData, "dosageForm"),
    strength: text(formData, "strength"),
    unit: text(formData, "unit"),
    storageCondition: text(formData, "storageCondition"),
    isControlled: checked(formData, "isControlled"),
    ...cartonValues(formData),
  }, (r) => `Medicine ${r.medicine.name} registered.`);
}

export async function updateMedicineCartonAction(_previous, formData) {
  return run(`/medicines/${text(formData, "medicineId")}/carton`, "PUT", {
    ...cartonValues(formData),
    confirmed: checked(formData, "confirmed"),
  }, (r) => `Carton of ${r.medicine.name} saved.`);
}

// Carton profiles and shelf presets: created without an id, edited with one.
const LIBRARIES = {
  carton: { path: "/medicines/carton-profiles", key: "profile", word: "Profile" },
  shelf: { path: "/warehouse/storage/presets", key: "preset", word: "Preset" },
};

export async function saveLibraryItemAction(_previous, formData) {
  const kind = text(formData, "kind");
  const id = text(formData, "id");
  const { path, key, word } = LIBRARIES[kind];
  return run(id ? `${path}/${id}` : path, id ? "PATCH" : "POST", {
    name: text(formData, "name"),
    lengthCm: text(formData, "lengthCm"),
    widthCm: text(formData, "widthCm"),
    heightCm: text(formData, "heightCm"),
    description: text(formData, "description") ?? null,
    ...(kind === "carton"
      ? {
          weightKg: text(formData, "weightKg"),
          orientationRestriction: checked(formData, "uprightOnly") ? "upright_only" : "none",
          packagingCategory: text(formData, "packagingCategory"),
        }
      : {
          maxLoadKg: text(formData, "maxLoadKg"),
          clearanceCm: text(formData, "clearanceCm"),
          storageCategory: text(formData, "storageCategory"),
        }),
  }, (r) => `${word} ${r[key].name} ${id ? "saved" : "created"}.`);
}

export async function setLibraryItemActiveAction(_previous, formData) {
  const { path, key, word } = LIBRARIES[text(formData, "kind")];
  return run(`${path}/${text(formData, "id")}`, "PATCH", { isActive: choice(formData, "isActive") }, (r) =>
    `${word} ${r[key].name} ${r[key].isActive ? "activated" : "deactivated"}.`);
}

export async function updateMedicineAction(_previous, formData) {
  return run(`/medicines/${text(formData, "medicineId")}`, "PATCH", {
    storageCondition: text(formData, "storageCondition"),
    isControlled: choice(formData, "isControlled"),
    isActive: choice(formData, "isActive"),
  }, (r) => `${r.medicine.name} saved.`);
}

// Role, status and assignment in one update: a pharmacy for pharmacy staff,
// a warehouse for warehouse staff and admins (the backend checks the rules).
export async function updateStaffAction(_previous, formData) {
  return run(`/warehouse/staff/${text(formData, "userId")}`, "PATCH", {
    role: text(formData, "role"),
    status: text(formData, "status"),
    pharmacyId: text(formData, "pharmacyId") ?? null,
    warehouseId: text(formData, "warehouseId") ?? null,
  }, (r) => `${r.staff.email}: ${r.staff.role.replace("_", " ")}, ${r.staff.status}.`);
}
