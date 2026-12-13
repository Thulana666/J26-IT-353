import Link from "next/link";
import { setUserStatusAction } from "@/app/dashboard/admin/actions";
import { MappedStatus } from "@/components/admin/status";
import { DataTable } from "@/components/app/data-table";
import { DetailList } from "@/components/app/detail-sheet";
import { FilterBar } from "@/components/app/filter-bar";
import { ErrorState } from "@/components/app/states";
import { StatusBadge } from "@/components/app/status-badge";
import { PageHeader } from "@/components/dashboard/page-header";
import { ActionForm } from "@/components/warehouse/action-form";
import { SelectField, TextAreaField } from "@/components/warehouse/fields";
import { Card, CardContent } from "@/components/ui/card";
import { organizationTypeLabel } from "@/lib/access";
import { ACCOUNT_STATUS, MEMBER_STATUS, ORGANIZATION_STATUS, PLATFORM_ROLES, formatDate, toOptions } from "@/lib/admin";
import { requirePlatformRole } from "@/lib/auth";
import { getNavItem } from "@/lib/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Users | PharmaTwin",
};

const COLUMNS = [
  { key: "account", header: "Account", sortable: true },
  { key: "organization", header: "Organization and role", sortable: true },
  { key: "status", header: "Account status", sortable: true },
  { key: "created", header: "Created", sortable: true },
];

// Every account on the platform, for the Main Admin. Click a row to see the
// account and change its status (activate, suspend, deactivate). Roles inside
// an organization are changed on the organization's page.
export default async function UsersPage({ searchParams }) {
  const { user } = await requirePlatformRole("main_admin");
  const page = getNavItem("/dashboard/admin/users");
  const params = await searchParams;
  const status = ACCOUNT_STATUS[params.status] ? params.status : "";

  const supabase = await createClient();
  let query = supabase
    .from("profiles")
    .select(
      "id, full_name, email, status, platform_role, created_at, memberships:organization_memberships(id, role, status, organization:organizations(id, name, type, status))"
    )
    .order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);
  const [{ data: profiles, error }, { data: roles }] = await Promise.all([
    query,
    supabase.from("organization_roles").select("role, label"),
  ]);
  const roleLabel = new Map((roles ?? []).map((r) => [r.role, r.label]));

  const rows = (profiles ?? []).map((p) => {
    const membership = p.memberships[0];
    const org = membership?.organization;
    const placement = p.platform_role
      ? PLATFORM_ROLES[p.platform_role]
      : org
        ? `${org.name} · ${roleLabel.get(membership.role) ?? membership.role}`
        : "Not in an organization";
    const name = p.full_name || p.email;
    const own = p.id === user.id;

    return {
      id: p.id,
      search: `${p.full_name ?? ""} ${p.email} ${org?.name ?? ""}`,
      sort: { account: name.toLowerCase(), organization: placement.toLowerCase(), status: p.status, created: p.created_at },
      cells: {
        account: (
          <>
            <div className="font-medium">{name}</div>
            <div className="text-xs text-muted-foreground">{p.email}</div>
          </>
        ),
        organization: (
          <>
            <div className={org || p.platform_role ? undefined : "text-muted-foreground"}>{placement}</div>
            {membership && membership.status !== "active" && <MappedStatus map={MEMBER_STATUS} status={membership.status} />}
            {p.platform_role && <StatusBadge tone="primary">Platform</StatusBadge>}
          </>
        ),
        status: <MappedStatus map={ACCOUNT_STATUS} status={p.status} />,
        created: formatDate(p.created_at),
      },
      detail: {
        title: name,
        description: p.email,
        body: (
          <div className="grid gap-6">
            <DetailList
              items={[
                ["Account status", <MappedStatus key="s" map={ACCOUNT_STATUS} status={p.status} />],
                ["Platform role", p.platform_role ? PLATFORM_ROLES[p.platform_role] : undefined],
                [
                  "Organization",
                  org ? (
                    <Link key="o" href={`/dashboard/admin/organizations/${org.id}`} className="underline-offset-4 hover:underline">
                      {org.name}
                    </Link>
                  ) : p.platform_role ? undefined : (
                    "Not in an organization"
                  ),
                ],
                ["Organization type", org ? organizationTypeLabel(org.type) : undefined],
                ["Organization status", org ? <MappedStatus key="os" map={ORGANIZATION_STATUS} status={org.status} /> : undefined],
                ["Role", membership ? roleLabel.get(membership.role) ?? membership.role : undefined],
                ["Membership", membership ? <MappedStatus key="ms" map={MEMBER_STATUS} status={membership.status} /> : undefined],
                ["Created", formatDate(p.created_at)],
              ]}
            />
            {own ? (
              <p className="text-sm text-muted-foreground">This is your own account. Another administrator must change its status.</p>
            ) : (
              <ActionForm action={setUserStatusAction} submitLabel="Change account status" resetOnSuccess={false}>
                <input type="hidden" name="userId" value={p.id} />
                <SelectField id={`status-${p.id}`} name="status" label="Account status" options={toOptions(ACCOUNT_STATUS)} defaultValue={p.status} />
                <TextAreaField id={`reason-${p.id}`} name="reason" label="Reason" rows={2} hint="Needed to suspend or deactivate. Recorded in the audit log." />
              </ActionForm>
            )}
            {org && (
              <p className="text-xs text-muted-foreground">
                To change this person&apos;s role, open{" "}
                <Link href={`/dashboard/admin/organizations/${org.id}`} className="underline-offset-4 hover:underline">
                  {org.name}
                </Link>
                .
              </p>
            )}
          </div>
        ),
      },
    };
  });

  return (
    <>
      <PageHeader title="Users" description={page?.description} mock={false} />
      <Card>
        <CardContent>
          {error ? (
            <ErrorState message={error.message} />
          ) : (
            <DataTable
              columns={COLUMNS}
              rows={rows}
              searchable
              searchPlaceholder="Filter by name, email or organization"
              defaultSort={{ key: "created", dir: "desc" }}
              empty={{ title: "No accounts match" }}
              toolbar={
                <FilterBar clearHref="/dashboard/admin/users" hasFilters={Boolean(status)}>
                  <SelectField id="status" label="Account status" options={toOptions(ACCOUNT_STATUS)} placeholder="All statuses" defaultValue={status} />
                </FilterBar>
              }
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
