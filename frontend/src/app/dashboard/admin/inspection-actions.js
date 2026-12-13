"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Main Admin inspection sessions. start_inspection() and end_inspection()
// check in the database that the caller is the Main Admin and write the audit
// log (20261217000000_inspection_sessions.sql). During a session row level
// security opens the organization read-only, and the backend refuses changes.

export async function startInspectionAction(_state, formData) {
  const organizationId = String(formData.get("organizationId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 5) return { ok: false, error: "Give a reason for the inspection (at least 5 characters)." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("start_inspection", { p_org: organizationId, p_reason: reason });
  if (error) return { ok: false, error: error.message };
  redirect("/dashboard");
}

export async function endInspectionAction() {
  const supabase = await createClient();
  const { data: organizationId, error } = await supabase.rpc("end_inspection");
  if (error) throw new Error(error.message);
  redirect(organizationId ? `/dashboard/admin/organizations/${organizationId}` : "/dashboard/admin");
}
