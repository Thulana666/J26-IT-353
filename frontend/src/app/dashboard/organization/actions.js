"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Organization members, for the organization's managers. The actions call
// database functions with the manager's own session; the functions check in
// the database that the caller manages the organization (org_add_member,
// org_update_member in 20261215000000_platform_access.sql, org_remove_member
// in 20261220000000_remove_member.sql). Results use the
// { ok, message } / { ok: false, error } shape of ActionForm.

const MEMBER_STATUSES = ["active", "suspended"];

function failure(error) {
  return { ok: false, error: error.message ?? "Something went wrong. Please try again." };
}

export async function addMemberAction(_state, formData) {
  const email = String(formData.get("email") ?? "").trim();
  const role = String(formData.get("role") ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Enter the account's email address." };
  if (!role) return { ok: false, error: "Choose a role." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("org_add_member", { p_email: email, p_role: role });
  if (error) return failure(error);
  revalidatePath("/dashboard/organization/members");
  return { ok: true, message: `${email} was added to your organization.` };
}

export async function updateMemberAction(_state, formData) {
  const membershipId = String(formData.get("membershipId") ?? "");
  const role = String(formData.get("role") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!MEMBER_STATUSES.includes(status)) return { ok: false, error: "Choose a status." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("org_update_member", { p_membership: membershipId, p_role: role, p_status: status });
  if (error) return failure(error);
  revalidatePath("/dashboard/organization/members");
  return { ok: true, message: "Member updated." };
}

// Removes a member: their access ends at once; the membership row and the
// audit entry stay, and the manager can add them again later.
export async function removeMemberAction(membershipId) {
  if (!membershipId) return { ok: false, error: "Member not found." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("org_remove_member", { p_membership: String(membershipId) });
  if (error) return failure(error);
  revalidatePath("/dashboard/organization/members");
  return { ok: true, message: "Member removed." };
}
