import Link from "next/link";
import { notFound } from "next/navigation";
import { setOrganizationStatusAction } from "@/app/dashboard/admin/actions";
import { MappedStatus } from "@/components/admin/status";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { ActionForm } from "@/components/warehouse/action-form";
import { SelectField, TextAreaField } from "@/components/warehouse/fields";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { organizationTypeLabel } from "@/lib/access";
import {
  ORGANIZATION_STATUS,
  actorNames,
  auditActionLabel,
  auditSummary,
  formatDateTime,
} from "@/lib/admin";
import { requirePlatformRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Organization | PharmaTwin",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Status changes the platform admin can make from each status (the database
// function checks them again; only a pending registration can be rejected).
const NEXT_STATUSES = {
  pending: ["active", "rejected"],
  active: ["suspended", "deactivated"],
  suspended: ["active", "deactivated"],
  rejected: ["active"],
  deactivated: ["active"],
};
const STATUS_ACTIONS = { active: "Approve or reactivate", rejected: "Reject", suspended: "Suspend", deactivated: "Deactivate" };

function Detail({ label, children }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children || <span className="text-muted-foreground">Not given</span>}</dd>
    </>
  );
}

// One organization for the platform admin: registration details, status with a
// reason, and its recent audit entries. Its staff are its own admins' business
// and are not shown (row level security does not return them either).
export default async function OrganizationPage({ params }) {
  await requirePlatformRole("main_admin");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();

  const supabase = await createClient();
  const { data: org, error } = await supabase.from("organizations").select("*").eq("id", id).maybeSingle();
  if (error) return <ErrorState message={error.message} />;
  if (!org) notFound();

  const { data: audit } = await supabase
    .from("audit_logs")
    .select("id, created_at, actor_id, actor_role, module, action, details")
    .eq("organization_id", id)
    .neq("entity_type", "organization_membership")
    .order("created_at", { ascending: false })
    .limit(20);
  const names = await actorNames(supabase, [org.approved_by, org.status_changed_by, ...(audit ?? []).map((a) => a.actor_id)]);
  const statusOptions = (NEXT_STATUSES[org.status] ?? []).map((value) => ({ value, label: STATUS_ACTIONS[value] }));

  return (
    <>
      <PageHeader title={org.name} description={`${organizationTypeLabel(org.type)} organization`} mock={false}>
        <MappedStatus map={ORGANIZATION_STATUS} status={org.status} />
      </PageHeader>

      <div className="grid items-start gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Registration</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              <Detail label="Registration no.">{org.registration_number}</Detail>
              <Detail label="Contact person">{org.contact_person}</Detail>
              <Detail label="Email">{org.email}</Detail>
              <Detail label="Phone">{org.phone}</Detail>
              <Detail label="Address">{org.address}</Detail>
              <Detail label="Registered">{formatDateTime(org.created_at)}</Detail>
              {org.approved_at && (
                <Detail label="Approved">
                  {formatDateTime(org.approved_at)}
                  {names.get(org.approved_by) && ` by ${names.get(org.approved_by)}`}
                </Detail>
              )}
              {org.status_changed_at && (
                <Detail label="Status changed">
                  {formatDateTime(org.status_changed_at)}
                  {names.get(org.status_changed_by) && ` by ${names.get(org.status_changed_by)}`}
                </Detail>
              )}
              {org.status_reason && <Detail label="Reason shown to the organization">{org.status_reason}</Detail>}
            </dl>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Change status</CardTitle>
            <CardDescription>
              Every status except active needs a reason; the organization&apos;s staff see it on their status page. Suspended,
              rejected and deactivated organizations cannot use PharmaTwin.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={setOrganizationStatusAction} submitLabel="Change status" resetOnSuccess={false}>
              <input type="hidden" name="organizationId" value={org.id} />
              <SelectField id="status" label="New status" options={statusOptions} placeholder="Choose…" required />
              <TextAreaField id="reason" label="Reason" rows={3} />
            </ActionForm>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>
            The latest 20 audit entries for this organization.{" "}
            <Link href={`/dashboard/admin/audit?organization=${org.id}`} className="font-medium text-foreground underline-offset-4 hover:underline">
              Full audit log
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent>
          {(audit ?? []).length === 0 ? (
            <EmptyState title="No activity recorded" />
          ) : (
            <ul className="divide-y text-sm">
              {audit.map((entry) => (
                <li key={entry.id} className="grid gap-0.5 py-2.5">
                  <span className="font-medium">{auditActionLabel(entry.action)}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatDateTime(entry.created_at)}
                    {names.get(entry.actor_id) && ` · ${names.get(entry.actor_id)}`}
                    {auditSummary(entry.details) && ` · ${auditSummary(entry.details)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
