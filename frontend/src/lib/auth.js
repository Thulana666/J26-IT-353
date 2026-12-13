import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { activeInspection, isUsable, legacyRole } from "@/lib/access";

// Returns the signed-in user, their profile and their access (my_access()),
// or redirects: to /login when signed out, to /account/status when the
// account or its organization may not use the application (pending,
// suspended, ...). Wrapped in cache() so layouts and pages share one lookup
// per request.
//
// profile.role is the role derived from the organization membership (see
// legacyRole() in lib/access.js), not the stored profiles.role, which no
// longer grants anything.
//
// Uses getClaims(), the same check as the proxy (src/lib/supabase/proxy.js).
// If the two disagreed (e.g. getUser() here while the proxy uses getClaims()),
// a revoked-but-unexpired session would bounce between /dashboard and /login.
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;

  if (!claims) redirect("/login");

  const user = { id: claims.sub, email: claims.email };

  const [{ data: stored }, { data: access }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, status, created_at").eq("id", user.id).single(),
    supabase.rpc("my_access"),
  ]);
  if (!isUsable(access)) redirect("/account/status");

  // readOnly: the Main Admin is inspecting an organization; pages hide their
  // change controls and the backend refuses changes.
  const profile = stored && { ...stored, role: legacyRole(access), readOnly: Boolean(activeInspection(access)) };
  return { user, profile, access };
});

// The signed-in user's access whatever its state (for the status page), or
// a redirect to /login.
export const requireSignedIn = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  const { data: access } = await supabase.rpc("my_access");
  return { user: { id: data.claims.sub, email: data.claims.email }, access };
});

// Platform console pages: the signed-in user must hold this platform role
// (main_admin or super_admin). Others go back to their dashboard. Row level
// security and the database functions check the role again.
export async function requirePlatformRole(platformRole) {
  const result = await requireUser();
  if (result.access?.platformRole !== platformRole) redirect("/dashboard");
  return result;
}
