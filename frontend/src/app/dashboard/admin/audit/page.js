import Link from "next/link";
import { DataTable } from "@/components/app/data-table";
import { DetailList } from "@/components/app/detail-sheet";
import { FilterBar } from "@/components/app/filter-bar";
import { ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { PagePagination } from "@/components/dashboard/page-pagination";
import { SelectField, TextField } from "@/components/warehouse/fields";
import { Card, CardContent } from "@/components/ui/card";
import { roleLabel } from "@/lib/access";
import { actorNames, auditActionLabel, auditSummary, formatDateTime } from "@/lib/admin";
import { requirePlatformRole } from "@/lib/auth";
import { getNavItem } from "@/lib/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Audit log | PharmaTwin",
};

const PAGE_SIZE = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULES = [
  { value: "platform", label: "Platform" },
  { value: "pharmacy", label: "Pharmacy" },
  { value: "cold_chain", label: "Cold chain" },
];

const COLUMNS = [
  { key: "time", header: "When" },
  { key: "action", header: "Action" },
  { key: "actor", header: "By" },
  { key: "organization", header: "Organization" },
  { key: "summary", header: "Details" },
];

// The platform's audit log, newest first, for the platform admin. Staff
// changes stay in the organization's own log.
export default async function AuditPage({ searchParams }) {
  await requirePlatformRole("main_admin");
  const page = getNavItem("/dashboard/admin/audit");
  const params = await searchParams;
  const pageNumber = Math.max(1, Number.parseInt(params.page, 10) || 1);
  const moduleFilter = MODULES.some((m) => m.value === params.module) ? params.module : "";
  const organization = UUID_RE.test(params.organization ?? "") ? params.organization : "";
  const action = String(params.action ?? "").trim().slice(0, 80);

  const supabase = await createClient();
  let query = supabase
    .from("audit_logs")
    .select("id, created_at, actor_id, actor_role, module, action, entity_type, entity_id, organization_id, inspection_session_id, details", {
      count: "exact",
    })
    .neq("entity_type", "organization_membership")
    .order("created_at", { ascending: false })
    .range((pageNumber - 1) * PAGE_SIZE, pageNumber * PAGE_SIZE - 1);
  if (moduleFilter) query = query.eq("module", moduleFilter);
  if (organization) query = query.eq("organization_id", organization);
  if (action) query = query.ilike("action", `%${action.replace(/[%_]/g, "")}%`);

  const [{ data: entries, count, error }, { data: organizations }] = await Promise.all([
    query,
    supabase.from("organizations").select("id, name").order("name"),
  ]);
  const orgName = new Map((organizations ?? []).map((o) => [o.id, o.name]));
  const names = await actorNames(supabase, (entries ?? []).map((e) => e.actor_id));
  const actorLabel = (e) => names.get(e.actor_id) ?? (e.actor_id ? "Organization account" : "System");

  const rows = (entries ?? []).map((e) => ({
    id: e.id,
    cells: {
      time: <span className="whitespace-nowrap">{formatDateTime(e.created_at)}</span>,
      action: (
        <>
          <div className="font-medium">{auditActionLabel(e.action)}</div>
          <div className="text-xs text-muted-foreground">{e.module}</div>
        </>
      ),
      actor: (
        <>
          <div>{actorLabel(e)}</div>
          {e.actor_role && <div className="text-xs text-muted-foreground">{roleLabel(e.actor_role)}</div>}
        </>
      ),
      organization: e.organization_id ? (
        <Link href={`/dashboard/admin/organizations/${e.organization_id}`} className="underline-offset-4 hover:underline">
          {orgName.get(e.organization_id) ?? "Organization"}
        </Link>
      ) : (
        <span className="text-muted-foreground">Platform</span>
      ),
      summary: <span className="line-clamp-2 text-xs text-muted-foreground">{auditSummary(e.details)}</span>,
    },
    detail: {
      title: auditActionLabel(e.action),
      description: formatDateTime(e.created_at),
      body: (
        <div className="grid gap-4">
          <DetailList
            items={[
              ["Action", e.action],
              ["Module", e.module],
              ["By", actorLabel(e)],
              ["Role", e.actor_role ? roleLabel(e.actor_role) : undefined],
              ["Organization", e.organization_id ? orgName.get(e.organization_id) ?? e.organization_id : "Platform"],
              ["Record", `${e.entity_type}${e.entity_id ? ` ${e.entity_id}` : ""}`],
              ["During inspection (removed feature)", e.inspection_session_id ? "Yes" : undefined],
            ]}
          />
          <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 text-xs">{JSON.stringify(e.details, null, 2)}</pre>
        </div>
      ),
    },
  }));

  const filters = Object.fromEntries(
    Object.entries({ module: moduleFilter, organization, action }).filter(([, value]) => value)
  );

  return (
    <>
      <PageHeader title="Audit log" description={page?.description} mock={false} />
      <Card>
        <CardContent>
          {error ? (
            <ErrorState message={error.message} />
          ) : (
            <>
              <DataTable
                columns={COLUMNS}
                rows={rows}
                pageSize={0}
                empty={{ title: "No audit entries match" }}
                caption={`${count ?? 0} entries`}
                toolbar={
                  <FilterBar clearHref="/dashboard/admin/audit" hasFilters={Object.keys(filters).length > 0}>
                    <SelectField id="module" label="Module" options={MODULES} placeholder="All modules" defaultValue={moduleFilter} />
                    <SelectField
                      id="organization"
                      label="Organization"
                      options={(organizations ?? []).map((o) => ({ value: o.id, label: o.name }))}
                      placeholder="All organizations"
                      defaultValue={organization}
                    />
                    <TextField id="action" label="Action contains" defaultValue={action} placeholder="e.g. status" />
                  </FilterBar>
                }
              />
              <PagePagination
                page={pageNumber}
                pageCount={Math.ceil((count ?? 0) / PAGE_SIZE)}
                basePath="/dashboard/admin/audit"
                params={filters}
              />
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
