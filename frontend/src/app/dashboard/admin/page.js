import Link from "next/link";
import { ClockIcon, HistoryIcon, PillBottleIcon, TruckIcon, UsersIcon, WarehouseIcon } from "lucide-react";
import { setOrganizationStatusAction } from "@/app/dashboard/admin/actions";
import { MappedStatus } from "@/components/admin/status";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { ActionForm } from "@/components/warehouse/action-form";
import { TextAreaField } from "@/components/warehouse/fields";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ORGANIZATION_TYPES } from "@/lib/access";
import { ORGANIZATION_STATUS, formatDateTime } from "@/lib/admin";
import { requirePlatformRole } from "@/lib/auth";
import { getNavItem } from "@/lib/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Registrations | PharmaTwin",
};

function Detail({ label, children }) {
  if (!children) return null;
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

// Main Admin home: organizations waiting for approval, with approve and
// reject (reason required), and platform totals.
export default async function RegistrationsPage() {
  await requirePlatformRole("main_admin");
  const page = getNavItem("/dashboard/admin");
  const supabase = await createClient();
  const [{ data: overview }, { data: pending, error }] = await Promise.all([
    supabase.rpc("platform_overview"),
    supabase
      .from("organizations")
      .select("id, name, type, registration_number, contact_person, email, phone, address, created_at")
      .eq("status", "pending")
      .order("created_at"),
  ]);
  // Organizations of one type: active, and waiting for approval.
  const countOf = (type, status) =>
    (overview?.organizations ?? []).find((g) => g.type === type && g.status === status)?.count ?? 0;
  const typeCard = (type, label, icon) => (
    <StatCard
      label={label}
      value={countOf(type, "active")}
      icon={icon}
      href={`/dashboard/admin/organizations?type=${type}`}
      hint={`${countOf(type, "pending")} waiting for approval`}
    />
  );

  return (
    <>
      <PageHeader title="Registrations" description={page?.description} mock={false} />

      {overview && (
        <section aria-label="Platform figures" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard
            label="Waiting for approval"
            value={overview.registrations.pending}
            icon={ClockIcon}
            tone={overview.registrations.pending ? "warning" : undefined}
            hint={`${overview.registrations.last30Days} registered in the last 30 days`}
          />
          {typeCard("pharmacy", "Active pharmacies", PillBottleIcon)}
          {typeCard("warehouse", "Active warehouses", WarehouseIcon)}
          {typeCard("delivery", "Active delivery organizations", TruckIcon)}
          <StatCard label="Accounts" value={overview.accounts.total} icon={UsersIcon} href="/dashboard/admin/users" hint={`${overview.accounts.withoutOrganization} not in an organization`} />
          <StatCard label="Audit events, last 7 days" value={overview.auditEvents7Days} icon={HistoryIcon} href="/dashboard/admin/audit" />
        </section>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Waiting for approval</CardTitle>
          <CardDescription>
            Check each registration before approving it. A rejected organization sees your reason on its status page and cannot use
            PharmaTwin.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <ErrorState message={error.message} />
          ) : pending.length === 0 ? (
            <EmptyState title="No registrations waiting">New pharmacy, warehouse and delivery registrations appear here.</EmptyState>
          ) : (
            <ul className="grid gap-4">
              {pending.map((org) => (
                <li key={org.id} className="grid gap-4 rounded-lg border p-4 lg:grid-cols-[1fr_minmax(0,22rem)]">
                  <div className="grid content-start gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/dashboard/admin/organizations/${org.id}`} className="font-medium underline-offset-4 hover:underline">
                        {org.name}
                      </Link>
                      <MappedStatus map={ORGANIZATION_STATUS} status="pending" />
                    </div>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                      <Detail label="Type">{ORGANIZATION_TYPES[org.type]}</Detail>
                      <Detail label="Registration no.">{org.registration_number || "Not given"}</Detail>
                      <Detail label="Contact">{org.contact_person}</Detail>
                      <Detail label="Email">{org.email}</Detail>
                      <Detail label="Phone">{org.phone}</Detail>
                      <Detail label="Address">{org.address}</Detail>
                      <Detail label="Registered">{formatDateTime(org.created_at)}</Detail>
                    </dl>
                  </div>
                  <div className="grid content-start gap-3">
                    <ActionForm action={setOrganizationStatusAction} submitLabel="Approve" pendingLabel="Approving…">
                      <input type="hidden" name="organizationId" value={org.id} />
                      <input type="hidden" name="status" value="active" />
                    </ActionForm>
                    <ActionForm action={setOrganizationStatusAction} submitLabel="Reject" pendingLabel="Rejecting…" variant="destructive">
                      <input type="hidden" name="organizationId" value={org.id} />
                      <input type="hidden" name="status" value="rejected" />
                      <TextAreaField id={`reject-${org.id}`} name="reason" label="Reason for rejecting" rows={2} required />
                    </ActionForm>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
