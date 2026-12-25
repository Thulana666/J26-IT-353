"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Platform settings. set_platform_setting() checks in the database that the
// caller is the Main Admin (platform owner), validates the value and writes
// the audit log.
export async function setPlatformSettingAction(_state, formData) {
  const key = String(formData.get("key") ?? "");
  const raw = String(formData.get("value") ?? "").trim();
  let value;
  if (key === "registration_requires_approval") {
    if (!["true", "false"].includes(raw)) return { ok: false, error: "Choose yes or no." };
    value = raw === "true";
  } else {
    return { ok: false, error: "Unknown setting." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_platform_setting", { p_key: key, p_value: value });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/dashboard/platform/settings");
  return { ok: true, message: "Setting saved." };
}
