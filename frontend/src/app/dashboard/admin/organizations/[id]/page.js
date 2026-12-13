import Link from "next/link";
import { notFound } from "next/navigation";
import { setOrganizationStatusAction, updateMemberAction } from "@/app/dashboard/admin/actions";
import { startInspectionAction } from "@/app/dashboard/admin/inspection-actions";
import { MappedStatus } from "@/components/admin/status";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { ActionForm } from "@/components/warehouse/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/warehouse/fields";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ORGANIZATION_TYPES } from "@/lib/access";
import {
  MEMBER_STATUS,
  ORGANIZATION_STATUS,
  actorNames,
  auditActionLabel,
  auditSummary,
  formatDateTime,
  toOptions,
} from "@/lib/admin";
import { requirePlatformRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Organization | PharmaTwin",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Status changes the Main Admin can make from each status (the database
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

// One organization for the Main Admin: registration details, status with a
// reason, members (role and status), and its recent audit entries.
export default async function OrganizationPage({ params }) {
  const { access } = await requirePlatformRole("main_admin");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();

  const supabase = await createClient();
  const { data: org, error } = await supabase.from("organizations").select("*").eq("id", id).maybeSingle();
  if (error) return <ErrorState message={error.message} />;
  if (!org) notFound();

  const [{ data: members, error: membersError }, { data: roles }, { data: audit }] = await Promise.all([
    supabase
      .from("organization_memberships")
      .select("id, user_id, role, status, created_at, profile:profiles(full_name, email, status)")
      .eq("organization_id", id)
      .order("created_at"),
    supabase.from("organization_roles").select("role, label").eq("organization_type", org.type).order("sort_order"),
    supabase
      .from("audit_logs")
      .select("id, created_at, actor_id, actor_role, module, action, details")
      .eq("organization_id", id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  const names = await actorNames(supabase, [org.approved_by, org.status_changed_by, ...(audit ?? []).map((a) => a.actor_id)]);
  const roleOptions = (roles ?? []).map((r) => ({ value: r.role, label: r.label }));
  const roleLabel = new Map(roleOptions.map((r) => [r.value, r.label]));
  const statusOptions = (NEXT_STATUSES[org.status] ?? []).map((value) => ({ value, label: STATUS_ACTIONS[value] }));

  return (
    <>
      <PageHeader title={org.name} description={`${ORGANIZATION_TYPES[org.type]} organization`} mock={false}>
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
              Every status except active needs a reason; the organization&apos;s members see it on their status page. Suspended,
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
          <CardTitle>Inspect this organization</CardTitle>
          <CardDescription>
            Opens {org.name}&apos;s workspace as its manager sees it, read-only, while you stay signed in as yourself. The
            session ends when you end it or after the inspection time set by the Super Admin. Starting and ending are recorded in
            the audit log with your reason.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {access.inspection?.organizationId === org.id ? (
            <p className="text-sm text-muted-foreground">You are inspecting this organization. Use the banner to end the inspection.</p>
          ) : (
            <ActionForm action={startInspectionAction} submitLabel="Start inspection" pendingLabel="Starting…" resetOnSuccess={false}>
              <input type="hidden" name="organizationId" value={org.id} />
              <TextAreaField
                id="inspection-reason"
                name="reason"
                label="Reason"
                rows={2}
                required
                minLength={5}
                maxLength={1000}
                hint={access.inspection ? `This ends your inspection of ${access.inspection.organizationName}.` : undefined}
              />
            </ActionForm>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Members</CardTitle>
          <CardDescription>Change a member&apos;s role or status. Suspending or removing a member needs a reason for the audit log.</CardDescription>
        </CardHeader>
        <CardContent>
          {membersError ? (
            <ErrorState message={membersError.message} />
          ) : members.length === 0 ? (
            <EmptyState title="No members" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Access</TableHead>
                  <TableHead>Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((m) => (
                  <TableRow key={m.id} className="align-top">
                    <TableCell>
                      <div className="font-medium">{m.profile?.full_name || m.profile?.email}</div>
                      <div className="text-xs text-muted-foreground">{m.profile?.email}</div>
                    </TableCell>
                    <TableCell>
                      <div>{roleLabel.get(m.role) ?? m.role}</div>
                      <MappedStatus map={MEMBER_STATUS} status={m.status} />
                    </TableCell>
                    <TableCell className="min-w-72">
                      <ActionForm action={updateMemberAction} submitLabel="Save" variant="outline" resetOnSuccess={false}>
                        <input type="hidden" name="membershipId" value={m.id} />
                        <input type="hidden" name="organizationId" value={org.id} />
                        <div className="grid gap-3 sm:grid-cols-2">
                          <SelectField id={`role-${m.id}`} name="role" label="Role" options={roleOptions} defaultValue={m.role} />
                          <SelectField id={`status-${m.id}`} name="status" label="Status" options={toOptions(MEMBER_STATUS)} defaultValue={m.status} />
                        </div>
                        <TextField id={`reason-${m.id}`} name="reason" label="Reason" placeholder="Needed to suspend or remove" />
                      </ActionForm>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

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
