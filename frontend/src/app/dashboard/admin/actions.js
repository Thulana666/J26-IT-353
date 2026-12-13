"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Main Admin console actions. Each calls a database function with the
// admin's own session; the function checks in the database that the caller
// is the Main Admin, validates the change and writes the audit log
// (20261215000000_platform_access.sql, 20261216000000_platform_consoles.sql).
// Results use the { ok, message } / { ok: false, error } shape of ActionForm.

const text = (formData, name) => String(formData.get(name) ?? "").trim();

async function run(fn, args, message, paths) {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: error.message };
  for (const path of paths) revalidatePath(path);
  return { ok: true, message };
}

const STATUS_MESSAGES = {
  active: "Organization approved and active.",
  rejected: "Registration rejected.",
  suspended: "Organization suspended.",
  deactivated: "Organization deactivated.",
};

export async function setOrganizationStatusAction(_state, formData) {
  const organizationId = text(formData, "organizationId");
  const status = text(formData, "status");
  const reason = text(formData, "reason");
  if (!STATUS_MESSAGES[status]) return { ok: false, error: "Choose a status." };
  if (status !== "active" && !reason) return { ok: false, error: "Give a reason. The organization sees it on its status page." };
  return run(
    "admin_set_organization_status",
    { p_org: organizationId, p_status: status, p_reason: reason || null },
    STATUS_MESSAGES[status],
    ["/dashboard/admin", "/dashboard/admin/organizations", `/dashboard/admin/organizations/${organizationId}`]
  );
}

export async function setUserStatusAction(_state, formData) {
  const userId = text(formData, "userId");
  const status = text(formData, "status");
  const reason = text(formData, "reason");
  if (!["active", "suspended", "inactive"].includes(status)) return { ok: false, error: "Choose a status." };
  if (status !== "active" && !reason) return { ok: false, error: "Give a reason for the audit log." };
  return run("admin_set_user_status", { p_user: userId, p_status: status, p_reason: reason || null }, "Account updated.", [
    "/dashboard/admin/users",
  ]);
}

export async function updateMemberAction(_state, formData) {
  const membershipId = text(formData, "membershipId");
  const organizationId = text(formData, "organizationId");
  const status = text(formData, "status");
  const reason = text(formData, "reason");
  if (!["active", "suspended", "deactivated"].includes(status)) return { ok: false, error: "Choose a status." };
  if (status !== "active" && !reason) return { ok: false, error: "Give a reason for suspending or removing a member." };
  return run(
    "admin_update_member",
    { p_membership: membershipId, p_role: text(formData, "role") || null, p_status: status, p_reason: reason || null },
    "Member updated.",
    [`/dashboard/admin/organizations/${organizationId}`, "/dashboard/admin/users"]
  );
}
