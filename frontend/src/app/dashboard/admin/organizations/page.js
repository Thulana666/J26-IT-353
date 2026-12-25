import Link from "next/link";
import { MappedStatus } from "@/components/admin/status";
import { DataTable } from "@/components/app/data-table";
import { FilterBar } from "@/components/app/filter-bar";
import { ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { SelectField } from "@/components/warehouse/fields";
import { Card, CardContent } from "@/components/ui/card";
import { ORGANIZATION_TYPES, organizationTypeLabel } from "@/lib/access";
import { ORGANIZATION_STATUS, formatDate, toOptions } from "@/lib/admin";
import { requirePlatformRole } from "@/lib/auth";
import { getNavItem } from "@/lib/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Organizations | PharmaTwin",
};

const TYPE_OPTIONS = Object.entries(ORGANIZATION_TYPES).map(([value, label]) => ({ value, label }));

const COLUMNS = [
  { key: "name", header: "Organization", sortable: true },
  { key: "type", header: "Type", sortable: true },
  { key: "status", header: "Status", sortable: true },
  { key: "members", header: "Active members", sortable: true, align: "right" },
  { key: "registered", header: "Registered", sortable: true },
];

// Every organization on the platform, for the Main Admin.
export default async function OrganizationsPage({ searchParams }) {
  await requirePlatformRole("main_admin");
  const page = getNavItem("/dashboard/admin/organizations");
  const params = await searchParams;
  const type = ORGANIZATION_TYPES[params.type] ? params.type : "";
  const status = ORGANIZATION_STATUS[params.status] ? params.status : "";

  const supabase = await createClient();
  let query = supabase
    .from("organizations")
    .select("id, name, type, status, is_test, contact_person, email, created_at, members:organization_memberships(status)")
    .order("name");
  if (type) query = query.eq("type", type);
  if (status) query = query.eq("status", status);
  const { data: organizations, error } = await query;

  const rows = (organizations ?? []).map((org) => {
    const members = org.members.filter((m) => m.status === "active").length;
    return {
      id: org.id,
      search: `${org.name} ${org.contact_person ?? ""} ${org.email ?? ""}`,
      sort: { name: org.name.toLowerCase(), type: org.type, status: org.status, members, registered: org.created_at },
      cells: {
        name: (
          <Link href={`/dashboard/admin/organizations/${org.id}`} className="font-medium underline-offset-4 hover:underline">
            {org.name}
          </Link>
        ),
        type: org.is_test ? `${organizationTypeLabel(org.type)} (your test organization)` : organizationTypeLabel(org.type),
        status: <MappedStatus map={ORGANIZATION_STATUS} status={org.status} />,
        members,
        registered: formatDate(org.created_at),
      },
      actions: [{ label: "Open", href: `/dashboard/admin/organizations/${org.id}` }],
    };
  });

  return (
    <>
      <PageHeader title="Organizations" description={page?.description} mock={false} />
      <Card>
        <CardContent>
          {error ? (
            <ErrorState message={error.message} />
          ) : (
            <DataTable
              columns={COLUMNS}
              rows={rows}
              searchable
              searchPlaceholder="Filter by name or contact"
              defaultSort={{ key: "name", dir: "asc" }}
              empty={{ title: "No organizations match", description: "Change the filters to see more." }}
              toolbar={
                <FilterBar clearHref="/dashboard/admin/organizations" hasFilters={Boolean(type || status)}>
                  <SelectField id="type" label="Type" options={TYPE_OPTIONS} placeholder="All types" defaultValue={type} />
                  <SelectField id="status" label="Status" options={toOptions(ORGANIZATION_STATUS)} placeholder="All statuses" defaultValue={status} />
                </FilterBar>
              }
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
