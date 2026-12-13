import { coldChainApi } from "@/lib/cold-chain/api";
import { getPharmacyContext } from "@/lib/pharmacy/page-data";
import { warehouseApi } from "@/lib/warehouse/api";
import { safe } from "@/lib/warehouse/page-data";
import { canSee } from "@/components/app/nav-sections";
import { AlertsMenu } from "@/components/app/alerts-menu";

// Same filter as the Shipments page: trips that are not finished.
const LIVE_TRIPS = { tripStatus: "ready_for_dispatch,allocated,in_transit", limit: 100 };

async function pharmacyItems() {
  const [context, error] = await getPharmacyContext();
  if (error) return [{ id: "pharmacy", label: "Pharmacy alerts", href: "/dashboard/pharmacy/alerts", error: true }];
  if (!context?.user?.canUsePharmacy || !context.currentPharmacy) return [];
  const { counts } = context;
  return [
    {
      id: "pharmacy",
      label: "Pharmacy stock and expiry alerts",
      detail: counts.criticalAlerts > 0 ? `${counts.criticalAlerts} critical` : null,
      count: counts.openAlerts,
      tone: counts.criticalAlerts > 0 ? "danger" : "warning",
      href: "/dashboard/pharmacy/alerts",
      alert: true,
    },
    {
      id: "receive",
      label: "Shipments to receive",
      count: counts.pendingReceipts,
      tone: "info",
      href: "/dashboard/pharmacy/receiving",
    },
  ];
}

async function warehouseItems() {
  const [data, error] = await safe(warehouseApi("/warehouse/fefo/alerts"));
  if (error) return [{ id: "fefo", label: "Warehouse expiry alerts", href: "/dashboard/warehouse/fefo", error: true }];
  const { expired = 0, critical = 0, near_expiry: near = 0 } = data.counts ?? {};
  return [
    {
      id: "fefo",
      label: "Warehouse batches expired or near expiry",
      detail: `${expired} expired, ${critical} critical, ${near} near expiry`,
      count: expired + critical + near,
      tone: expired + critical > 0 ? "danger" : "warning",
      href: "/dashboard/warehouse/fefo",
      alert: true,
    },
  ];
}

async function coldChainItems() {
  const [data, error] = await safe(coldChainApi("/shipments", { query: LIVE_TRIPS }));
  if (error) return [{ id: "cold-chain", label: "Cold-chain alerts", href: "/dashboard/cold-chain", error: true }];
  const shipments = data.shipments ?? [];
  const open = shipments.reduce((sum, s) => sum + (s.openAlerts?.count ?? 0), 0);
  const high = shipments.filter((s) => s.openAlerts?.highestLevel === "high").length;
  return [
    {
      id: "cold-chain",
      label: "Open cold-chain alerts",
      detail: high > 0 ? `${high} shipment${high === 1 ? "" : "s"} at high level` : null,
      count: open,
      tone: high > 0 ? "danger" : "warning",
      href: "/dashboard/cold-chain",
      alert: true,
    },
  ];
}

// Alert counts for the top bar. Each source is read only when the role can
// open its page (lib/navigation.js); a source that fails shows as unavailable.
export async function AlertsBell({ role }) {
  const groups = await Promise.all([
    canSee(role, "/dashboard/pharmacy/alerts") ? pharmacyItems() : [],
    canSee(role, "/dashboard/warehouse/fefo") ? warehouseItems() : [],
    canSee(role, "/dashboard/cold-chain") ? coldChainItems() : [],
  ]);
  const items = groups.flat();
  if (items.length === 0) return null;
  return <AlertsMenu items={items} />;
}
