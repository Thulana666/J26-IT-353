"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Where each mode starts.
const HOME = {
  platform: "/dashboard/admin",
  pharmacy: "/dashboard/pharmacy",
  warehouse: "/dashboard/warehouse",
};

// platform admin test mode. set_workspace_mode() checks in the database that the
// caller is the platform admin, opens the test organization of that type (created
// on first use) and writes the audit log. Returns an error, or redirects.
export async function setWorkspaceModeAction(mode) {
  if (!Object.hasOwn(HOME, mode)) return { error: "Choose a mode." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_workspace_mode", { p_mode: mode });
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  redirect(HOME[mode]);
}
