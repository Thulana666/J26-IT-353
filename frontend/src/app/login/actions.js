"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { homeFor, isUsable } from "@/lib/access";

export async function login(_prevState, formData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Please enter your email and password.", email };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    if (error.name === "AuthRetryableFetchError") {
      console.error("Supabase signIn failed:", error);
      return {
        error: "Could not reach the authentication server. Please try again.",
        email,
      };
    }
    return { error: "Invalid email or password.", email };
  }

  const { data: access } = await supabase.rpc("my_access");

  if (access?.state === "inactive") {
    await supabase.auth.signOut();
    return {
      error: "Your account is inactive. Please contact your organization's admin.",
      email,
    };
  }

  // Organizations waiting for approval (or suspended, ...) see the status page.
  redirect(isUsable(access) ? homeFor(access) : "/account/status");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
