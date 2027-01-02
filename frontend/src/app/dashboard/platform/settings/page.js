import { setPlatformSettingAction } from "@/app/dashboard/platform/actions";
import { ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { ActionForm } from "@/components/warehouse/action-form";
import { SelectField } from "@/components/warehouse/fields";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SETTING_LABELS, formatDateTime } from "@/lib/admin";
import { requirePlatformRole } from "@/lib/auth";
import { getNavItem } from "@/lib/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Platform settings | PharmaTwin",
};

// The platform owner's settings. Each change is audited.
export default async function PlatformSettingsPage() {
  await requirePlatformRole("main_admin");
  const page = getNavItem("/dashboard/platform/settings");
  const supabase = await createClient();
  const { data, error } = await supabase.from("platform_settings").select("key, value, description, updated_at");
  const settings = new Map((data ?? []).map((s) => [s.key, s]));
  const approval = settings.get("registration_requires_approval");
  const updated = (s) => (s?.updated_at ? `Last changed ${formatDateTime(s.updated_at)}.` : "");

  return (
    <>
      <PageHeader title="Platform settings" description={page?.description} mock={false} />
      {error ? (
        <ErrorState message={error.message} />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {approval && (
            <Card>
              <CardHeader>
                <CardTitle>{SETTING_LABELS.registration_requires_approval}</CardTitle>
                <CardDescription>
                  {approval.description} When off, new organizations can use PharmaTwin as soon as they register. {updated(approval)}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={setPlatformSettingAction} submitLabel="Save" resetOnSuccess={false}>
                  <input type="hidden" name="key" value="registration_requires_approval" />
                  <SelectField
                    id="approval"
                    name="value"
                    label="Approval"
                    options={[
                      { value: "true", label: "Required: you approve each organization" },
                      { value: "false", label: "Not required: organizations start active" },
                    ]}
                    defaultValue={String(approval.value)}
                  />
                </ActionForm>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
