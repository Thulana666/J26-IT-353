// Allowed values, matching the check constraints in
// supabase/migrations/20261008000000_create_warehouse_schema.sql and
// 20261225000000_warehouse_physical_dimensions.sql.

module.exports = {
  STORAGE_CONDITIONS: ["ambient", "cool", "refrigerated", "frozen"],
  ZONE_TYPES: ["storage", "quarantine"],
  ACCESSIBILITY: ["high", "medium", "low"],
  BATCH_STATUSES: ["active", "quarantined", "recalled", "disposed"],
  // Statuses an admin may set directly; "disposed" is set by disposal movements.
  SETTABLE_BATCH_STATUSES: ["active", "quarantined", "recalled"],
  PACKAGING_CATEGORIES: ["standard", "bulk", "cold_chain", "fragile", "other"],
  STORAGE_CATEGORIES: ["general", "heavy_duty", "cold_storage", "secure", "other"],
  // strict: stock only goes where the physical fit can be checked.
  PHYSICAL_VALIDATION: ["standard", "strict"],
};
