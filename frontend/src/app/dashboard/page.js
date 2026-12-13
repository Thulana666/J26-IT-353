import {
  ArrowRightIcon,
  BellIcon,
  CalendarClockIcon,
  ClipboardListIcon,
  EarthIcon,
  PackageIcon,
  ThermometerIcon,
  TruckIcon,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { coldChainApi } from "@/lib/cold-chain/api";
import { limitState } from "@/lib/cold-chain/format";
import { getDetectedEvents } from "@/lib/data";
import { formatDate, formatNumber } from "@/lib/format";
import { dashboardNav } from "@/lib/navigation";
import { pharmacyApi } from "@/lib/pharmacy/api";
import { ALERT_TYPES, SEVERITY } from "@/lib/pharmacy/format";
import { warehouseApi } from "@/lib/warehouse/api";
import { MOVEMENT_LABELS, formatDateTime, medicineLabel } from "@/lib/warehouse/format";
import { safe } from "@/lib/warehouse/page-data";
import { canSee } from "@/components/app/nav-sections";
import { EmptyState } from "@/components/app/states";
import { StatusBadge } from "@/components/app/status-badge";
import { NavIcon } from "@/components/dashboard/nav-icon";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { ExpiryBadge, MovementBadge } from "@/components/warehouse/warehouse-badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = {
  title: "Dashboard | PharmaTwin",
};

// Same filter as the Shipments page: trips that are not finished.
const LIVE_TRIPS = { tripStatus: "ready_for_dispatch,allocated,in_transit", limit: 100 };
const ATTENTION_SHOWN = 8;

const outsideLimits = (s) =>
  [
    limitState(s.latestReading?.temperatureC, s.limits.tempMinC, s.limits.tempMaxC),
    limitState(s.latestReading?.humidityPct, s.limits.humidityMinPct, s.limits.humidityMaxPct),
  ].some((state) => state === "above" || state === "below");

const none = Promise.resolve([null, null]);

export default async function DashboardPage() {
  const { user, profile, access } = await requireUser();
  // Platform administrators have no organization workspace: their console is
  // their home, except while the Main Admin inspects an organization.
  if (access?.platformRole === "main_admin" && !access.inspection) redirect("/dashboard/admin");
  if (access?.platformRole === "super_admin") redirect("/dashboard/platform");
  const displayName = profile?.full_name || user.email;
  const role = profile?.status === "active" ? profile.role : null;

  // Each module is read only when the role can open its pages; a module that
  // fails to load is reported, the others still show.
  const show = {
    coldChain: canSee(role, "/dashboard/cold-chain"),
    warehouse: canSee(role, "/dashboard/warehouse"),
    pharmacy: canSee(role, "/dashboard/pharmacy"),
    events: canSee(role, "/dashboard/medicine-impact/events"),
  };
  const [[shipments, shipmentsError], [summary, summaryError], [fefo], [moves], [pharmacy, pharmacyError], [events]] =
    await Promise.all([
      show.coldChain ? safe(coldChainApi("/shipments", { query: LIVE_TRIPS })) : none,
      show.warehouse ? safe(warehouseApi("/warehouse/inventory/summary")) : none,
      show.warehouse ? safe(warehouseApi("/warehouse/fefo/alerts")) : none,
      show.warehouse ? safe(warehouseApi("/warehouse/movements", { query: { pageSize: 6 } })) : none,
      show.pharmacy ? safe(pharmacyApi("/pharmacy/dashboard")) : none,
      show.events ? safe(getDetectedEvents()) : none,
    ]);

  const live = shipments?.shipments ?? [];
  const inTransit = live.filter((s) => s.trip?.status === "in_transit").length;
  const breaches = live.filter((s) => s.monitoringStatus === "active" && outsideLimits(s));
  const coldAlerts = live.reduce((sum, s) => sum + (s.openAlerts?.count ?? 0), 0);
  const expiring = summary ? summary.expiry.near_expiry.batches + summary.expiry.critical.batches : 0;
  const expired = summary?.expiry.expired.batches ?? 0;
  const pf = pharmacy?.figures;
  const activeEvents = (events?.events ?? []).filter((e) => e.status === "active");

  // Headline figures (at most six), in order of urgency.
  const stats = [];
  if (show.coldChain && shipments) {
    stats.push(
      <StatCard
        key="breach"
        label="Outside temperature or humidity limits"
        value={formatNumber(breaches.length)}
        hint={`of ${live.filter((s) => s.monitoringStatus === "active").length} monitored shipments`}
        icon={ThermometerIcon}
        tone={breaches.length > 0 ? "danger" : undefined}
        href="/dashboard/cold-chain"
      />,
      <StatCard
        key="transit"
        label="Shipments in transit"
        value={formatNumber(inTransit)}
        hint={`${coldAlerts} open cold-chain alert${coldAlerts === 1 ? "" : "s"}`}
        icon={TruckIcon}
        href="/dashboard/cold-chain"
      />
    );
  }
  if (show.warehouse && summary) {
    stats.push(
      <StatCard
        key="expiry"
        label="Warehouse batches expired or near expiry"
        value={formatNumber(expired + expiring)}
        hint={`${expired} expired, ${expiring} near or critical`}
        icon={CalendarClockIcon}
        tone={expired > 0 ? "danger" : expiring > 0 ? "warning" : undefined}
        href="/dashboard/warehouse/fefo"
      />,
      <StatCard
        key="stock"
        label="Warehouse stock on hand"
        value={formatNumber(summary.totals.units)}
        hint={`units in ${formatNumber(summary.totals.batches)} batches`}
        icon={PackageIcon}
        href="/dashboard/warehouse/inventory"
      />
    );
  }
  if (show.pharmacy && pf) {
    stats.push(
      <StatCard
        key="reorder"
        label="Pharmacy products to reorder"
        value={formatNumber(pf.reorderRecommendations)}
        hint={`${formatNumber(pf.productsInStock)} of ${formatNumber(pf.productsStocked)} products in stock`}
        icon={ClipboardListIcon}
        tone={pf.reorderRecommendations > 0 ? "warning" : undefined}
        href="/dashboard/pharmacy/orders"
      />,
      <StatCard
        key="palerts"
        label="Pharmacy open alerts"
        value={formatNumber(pf.openAlerts.total)}
        hint={`${pf.openAlerts.critical} critical`}
        icon={BellIcon}
        tone={pf.openAlerts.critical > 0 ? "danger" : undefined}
        href="/dashboard/pharmacy/alerts"
      />
    );
  }
  if (stats.length < 6 && show.events && events) {
    stats.push(
      <StatCard
        key="events"
        label="Active pharmaceutical events"
        value={formatNumber(activeEvents.length)}
        hint={`${formatNumber(events.events.length)} detected from collected news`}
        icon={EarthIcon}
        href="/dashboard/medicine-impact/events"
      />
    );
  }

  // Items that need someone to act, most urgent first.
  const attention = [
    ...breaches.map((s) => ({
      key: `ship-${s.shipmentId}`,
      rank: 0,
      title: `${s.shipmentNumber} is outside its limits`,
      detail: `Cold chain, ${s.origin?.name ?? "?"} to ${s.destination?.name ?? "?"}`,
      badge: (
        <StatusBadge tone="danger">
          {limitState(s.latestReading?.temperatureC, s.limits.tempMinC, s.limits.tempMaxC) === "ok" ? "Humidity breach" : "Temperature breach"}
        </StatusBadge>
      ),
      href: `/dashboard/cold-chain/${s.shipmentId}`,
    })),
    ...(pharmacy?.alerts ?? [])
      .filter((a) => a.severity !== "info")
      .map((a) => ({
        key: `ph-${a.id}`,
        rank: a.severity === "critical" ? 1 : 3,
        title: a.title,
        detail: `Pharmacy, ${ALERT_TYPES[a.type] ?? a.type}`,
        badge: <StatusBadge tone={SEVERITY[a.severity]?.[1]}>{SEVERITY[a.severity]?.[0] ?? a.severity}</StatusBadge>,
        href: "/dashboard/pharmacy/alerts",
      })),
    ...(fefo?.alerts ?? [])
      .filter((a) => a.expiry?.status === "expired" || a.expiry?.status === "critical")
      .map((a) => ({
        key: `fefo-${a.warehouseId}-${a.batchId}`,
        rank: a.expiry.status === "expired" ? 2 : 4,
        title: `Batch ${a.batchNumber}: ${medicineLabel(a)}`,
        detail: `Warehouse, ${formatNumber(a.quantity)} units, expires ${formatDate(a.expiryDate)}`,
        badge: <ExpiryBadge expiry={a.expiry} />,
        href: `/dashboard/warehouse/batches/${a.batchId}`,
      })),
  ]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, ATTENTION_SHOWN);

  const loadErrors = [
    shipmentsError && "cold chain",
    summaryError && "warehouse",
    pharmacyError && "pharmacy",
  ].filter(Boolean);
  const modules = dashboardNav.filter((item) => item.href !== "/dashboard" && canSee(role, item.href));
  const movements = moves?.movements ?? [];

  return (
    <>
      <PageHeader
        title={`Welcome back, ${displayName}`}
        description="What needs attention across the supply chain right now."
        mock={false}
      />

      {loadErrors.length > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          Figures for {loadErrors.join(", ")} could not be loaded. Open the module for details.
        </p>
      )}

      {stats.length > 0 && (
        <section aria-label="Key figures" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stats.slice(0, 6)}
        </section>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Needs attention</CardTitle>
            <CardDescription>Breaches, critical alerts and batches past or close to expiry.</CardDescription>
          </CardHeader>
          <CardContent>
            {attention.length === 0 ? (
              <EmptyState title="Nothing needs attention">No breaches, critical alerts or expiring batches right now.</EmptyState>
            ) : (
              <ul className="divide-y">
                {attention.map((item) => (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2.5 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{item.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
                      </span>
                      <span className="shrink-0">{item.badge}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{show.warehouse ? "Recent warehouse activity" : "Your modules"}</CardTitle>
            {show.warehouse && (
              <CardDescription>
                <Link href="/dashboard/warehouse/movements" className="font-medium text-foreground underline-offset-4 hover:underline">
                  All movements
                </Link>
              </CardDescription>
            )}
          </CardHeader>
          <CardContent>
            {show.warehouse ? (
              movements.length === 0 ? (
                <EmptyState title="No movements recorded yet" />
              ) : (
                <ul className="divide-y">
                  {movements.map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate text-sm">
                          {m.batch?.medicineName ? medicineLabel(m.batch) : (MOVEMENT_LABELS[m.movementType] ?? m.movementType)}
                        </span>
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          {formatNumber(m.quantity)} units, {formatDateTime(m.createdAt)}
                        </span>
                      </span>
                      <MovementBadge type={m.movementType} />
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <ModuleLinks modules={modules} />
            )}
          </CardContent>
        </Card>
      </div>

      {show.warehouse && modules.length > 0 && (
        <section aria-labelledby="modules-heading" className="space-y-3">
          <h2 id="modules-heading" className="text-sm font-semibold">
            Modules
          </h2>
          <ModuleLinks modules={modules} columns />
        </section>
      )}
    </>
  );
}

function ModuleLinks({ modules, columns = false }) {
  return (
    <ul className={columns ? "grid gap-2 sm:grid-cols-2 xl:grid-cols-4" : "grid gap-1"}>
      {modules.map((module) => (
        <li key={module.href}>
          <Link
            href={module.href}
            className="group flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-sm transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <NavIcon name={module.icon} className="text-primary" />
            <span className="min-w-0 flex-1 truncate font-medium">{module.title}</span>
            <ArrowRightIcon className="size-4 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
