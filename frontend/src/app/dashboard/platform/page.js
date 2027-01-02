import { ActivityIcon, BuildingIcon, ClockIcon } from "lucide-react";
import { ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ORGANIZATION_TYPES } from "@/lib/access";
import { ORGANIZATION_STATUS, formatDateTime } from "@/lib/admin";
import { requirePlatformRole } from "@/lib/auth";
import { formatNumber } from "@/lib/format";
import { getNavItem } from "@/lib/navigation";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Platform overview | PharmaTwin",
};

const STATUSES = Object.keys(ORGANIZATION_STATUS);

// The platform's own event intelligence only: the owner sees no figures from
// pharmacies' or warehouses' operations.
const ACTIVITY = [
  ["activeEvents", "Active health and supply events"],
  ["articles30Days", "News articles collected, last 30 days"],
];

// The platform admin's totals from platform_overview(): organizations,
// registrations and events. No account or staff figures.
export default async function PlatformOverviewPage() {
  await requirePlatformRole("main_admin");
  const page = getNavItem("/dashboard/platform");
  const supabase = await createClient();
  const { data: o, error } = await supabase.rpc("platform_overview");

  if (error) {
    return (
      <>
        <PageHeader title="Platform overview" description={page?.description} mock={false} />
        <ErrorState message={error.message} />
      </>
    );
  }

  const count = (type, status) => o.organizations.find((g) => g.type === type && g.status === status)?.count ?? 0;
  const totalOrgs = o.organizations.reduce((n, g) => n + g.count, 0);

  return (
    <>
      <PageHeader title="Platform overview" description={page?.description} mock={false} />
      <p className="-mt-3 text-xs text-muted-foreground">Figures as of {formatDateTime(o.generatedAt)}.</p>

      <section aria-label="Key figures" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Organizations" value={formatNumber(totalOrgs)} icon={BuildingIcon} hint={`${o.registrations.last30Days} registered in the last 30 days`} />
        <StatCard
          label="Waiting for approval"
          value={formatNumber(o.registrations.pending)}
          icon={ClockIcon}
          tone={o.registrations.pending ? "warning" : undefined}
        />
        <StatCard label="Audit events, last 7 days" value={formatNumber(o.auditEvents7Days)} icon={ActivityIcon} />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Organizations by status</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                {STATUSES.map((s) => (
                  <TableHead key={s} className="text-right">
                    {ORGANIZATION_STATUS[s][0]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {Object.entries(ORGANIZATION_TYPES).map(([type, label]) => (
                <TableRow key={type}>
                  <TableCell className="font-medium">{label}</TableCell>
                  {STATUSES.map((s) => (
                    <TableCell key={s} className="text-right tabular-nums">
                      {count(type, s)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Event intelligence</CardTitle>
          <CardDescription>The platform&apos;s shared news and event analysis.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
            {ACTIVITY.map(([key, label]) => (
              <div key={key} className="flex items-baseline justify-between gap-4 border-b pb-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{formatNumber(o.activity[key])}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </>
  );
}
