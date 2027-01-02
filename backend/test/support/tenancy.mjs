// Test helper: gives a test account the access its legacy profiles.role had,
// in the multi-tenant model (organization memberships and platform roles,
// supabase/migrations/20261214*). Row level security reads only these.
//
//   pharmacy_staff  -> pharmacy_staff of the pharmacy's organization
//   warehouse_staff -> warehouse_staff of the warehouse's organization
//                      (the first warehouse when none is given)
//   driver          -> delivery_operator (Driver) of the warehouse's organization
//                      (the first warehouse when none is given)
//   admin           -> platform role main_admin
//   user            -> nothing
//
// Runs as the database owner, like the SQL editor.

export async function linkLegacyRole(db, userId, role, { pharmacyId = null, warehouseId = null } = {}) {
  const member = (sql, params) =>
    db.query(
      `insert into public.organization_memberships (user_id, organization_id, role)
       ${sql} on conflict (user_id, organization_id) do update set role = excluded.role, status = 'active'`,
      params
    );

  if (role === "pharmacy_staff" && pharmacyId) {
    await member("select $1, organization_id, 'pharmacy_staff' from public.pharmacies where id = $2", [userId, pharmacyId]);
  } else if (role === "warehouse_staff") {
    await member(
      `select $1, organization_id, 'warehouse_staff' from public.warehouses
       where id = coalesce($2::uuid, (select id from public.warehouses order by created_at, id limit 1))`,
      [userId, warehouseId]
    );
  } else if (role === "driver") {
    await member(
      `select $1, organization_id, 'delivery_operator' from public.warehouses
       where id = coalesce($2::uuid, (select id from public.warehouses order by created_at, id limit 1))`,
      [userId, warehouseId]
    );
  } else if (role === "admin") {
    await db.query("update public.profiles set platform_role = 'main_admin' where id = $1", [userId]);
  }
}

// Writes an inspection session row for a Main Admin, and returns a function
// that ends it. Inspection mode was removed (20261218000000): such a row must
// grant nothing.
export async function inspect(db, adminId, organizationId) {
  const { rows } = await db.query(
    "insert into public.admin_inspection_sessions (admin_id, organization_id, reason) values ($1, $2, 'Automated test') returning id",
    [adminId, organizationId]
  );
  return () =>
    db.query("update public.admin_inspection_sessions set ended_at = now(), end_reason = 'ended' where id = $1", [rows[0].id]);
}
