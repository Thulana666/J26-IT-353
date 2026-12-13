"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { REGISTRATION_TYPES, joinSchema } from "@/lib/registration";

// Creates the account with Supabase Auth. For an organization, the
// registration details travel with the sign-up and the database's
// handle_new_user() trigger creates the organization (pending approval when
// that setting is on), its pharmacy or warehouse record and the manager
// membership in the same transaction as the account: if any step fails,
// nothing is created. Nobody can register as an administrator.
//
// type: "pharmacy" | "warehouse" | "delivery" | "join"
// Returns { error, fields? } on failure; redirects on success.
export async function register(type, input) {
  const schema = type === "join" ? joinSchema : REGISTRATION_TYPES[type]?.schema;
  if (!schema) return { error: "Choose what you are registering." };

  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fields = {};
    for (const issue of parsed.error.issues) fields[issue.path.join(".")] ??= issue.message;
    return { error: "Check the highlighted fields.", fields };
  }
  const values = parsed.data;

  const data =
    type === "join"
      ? { full_name: values.fullName }
      : {
          full_name: values.contactPerson,
          registration: {
            type,
            name: values.name,
            registration_number: values.registrationNumber || null,
            contact_person: values.contactPerson,
            phone: values.phone,
            address: values.address,
          },
        };

  const supabase = await createClient();
  const { data: result, error } = await supabase.auth.signUp({
    email: values.email,
    password: values.password,
    options: { data },
  });

  if (error) {
    console.error("Supabase signUp failed:", error);
    if (error.name === "AuthRetryableFetchError") {
      return { error: "Could not reach the authentication server. Please try again." };
    }
    if (/already registered|already exists/i.test(error.message)) {
      return { error: "An account with this email already exists. Sign in instead.", fields: { email: "This email is already registered." } };
    }
    if (/database error/i.test(error.message)) {
      return { error: "The registration could not be saved. Check the details and try again." };
    }
    return { error: error.message };
  }

  // With email confirmation on, Supabase returns no session until the email
  // is confirmed.
  if (!result.session) {
    return { confirmEmail: true };
  }

  // The status page explains a pending approval; active accounts continue to
  // their workspace from there.
  redirect("/account/status");
}
