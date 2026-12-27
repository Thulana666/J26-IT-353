import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  BadgeDollarSign,
  Building2,
  CalendarClock,
  ChartLine,
  ClipboardList,
  Cpu,
  Earth,
  FileText,
  FileChartColumn,
  FlaskConical,
  History,
  IdCard,
  LayoutDashboard,
  MapPin,
  Newspaper,
  Package,
  PackageCheck,
  PackagePlus,
  PackageSearch,
  Pill,
  QrCode,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Thermometer,
  TrendingUp,
  TriangleAlert,
  Truck,
  Undo2,
  UserCog,
  Users,
  Warehouse,
} from "lucide-react";
import { visibleNav } from "@/lib/navigation";

// Sidebar information architecture. This file only groups and labels the
// pages defined in lib/navigation.js; routes, roles and page descriptions stay
// there. An item is shown only when visibleNav(role) contains its route, so
// role visibility is exactly what it was before.
//
// `also`: other paths that belong to the item (detail pages without their
// own menu entry), used for the active state and the breadcrumb.
// `visibleWith`: show the item whenever this other route is visible (for
// pages that are not in lib/navigation.js).
// `notImplemented`: a feature of the workspace that does not exist yet; shown
// disabled with that label, never as a link.
export const NAV_SECTIONS = [
  {
    id: "overview",
    title: "Overview",
    items: [{ label: "Dashboard", href: "/dashboard", icon: LayoutDashboard }],
  },
  {
    id: "platform-admin",
    title: "Platform administration",
    items: [
      { label: "Registrations", href: "/dashboard/admin", icon: ShieldCheck },
      {
        label: "Organizations",
        href: "/dashboard/admin/organizations",
        icon: Building2,
      },
      { label: "Users", href: "/dashboard/admin/users", icon: Users },
      { label: "Audit log", href: "/dashboard/admin/audit", icon: History },
      { label: "Platform totals", href: "/dashboard/platform", icon: BarChart3 },
      { label: "Platform settings", href: "/dashboard/platform/settings", icon: Settings },
    ],
  },
  {
    id: "warehouse",
    title: "Warehouse",
    items: [
      { label: "Overview", href: "/dashboard/warehouse", icon: Warehouse },
      { label: "Inventory", href: "/dashboard/warehouse/inventory", icon: Boxes, also: ["/dashboard/warehouse/batches"] },
      { label: "Receive stock", href: "/dashboard/warehouse/allocation", icon: PackagePlus },
      { label: "FEFO and expiry", href: "/dashboard/warehouse/fefo", icon: CalendarClock },
      { label: "QR scan", href: "/dashboard/warehouse/qr", icon: QrCode },
      { label: "Storage", href: "/dashboard/warehouse/storage", icon: MapPin },
      { label: "Movements", href: "/dashboard/warehouse/movements", icon: ArrowLeftRight },
    ],
  },
  {
    id: "fulfilment",
    title: "Fulfilment",
    items: [
      { label: "Pharmacy orders", href: "/dashboard/warehouse/orders", icon: ClipboardList },
      { label: "Discrepancies", href: "/dashboard/warehouse/discrepancies", icon: TriangleAlert },
      { label: "Returns", href: "/dashboard/warehouse/returns", icon: Undo2 },
    ],
  },
  {
    id: "logistics",
    title: "Logistics",
    items: [
      { label: "Shipments", href: "/dashboard/cold-chain", icon: Thermometer },
      { label: "New shipment", href: "/dashboard/cold-chain/start", icon: PackageCheck },
      { label: "Delivered", href: "/dashboard/cold-chain/history", icon: History },
      { label: "Drivers", href: "/dashboard/cold-chain/drivers", icon: IdCard },
      { label: "Trucks", href: "/dashboard/cold-chain/trucks", icon: Truck },
      { label: "Sensors", href: "/dashboard/cold-chain/devices", icon: Cpu },
    ],
  },
  {
    id: "pharmacy",
    title: "Pharmacy",
    items: [
      { label: "Overview", href: "/dashboard/pharmacy", icon: Pill },
      { label: "Inventory", href: "/dashboard/pharmacy/inventory", icon: PackageSearch },
      { label: "Receiving", href: "/dashboard/pharmacy/receiving", icon: PackageCheck },
      { label: "Point of sale", href: "/dashboard/pharmacy/pos", icon: ShoppingCart },
      { label: "Orders", href: "/dashboard/pharmacy/orders", icon: Receipt },
      { label: "Returns", href: "/dashboard/pharmacy/returns", icon: Undo2 },
      { label: "Discrepancies", href: "/dashboard/pharmacy/discrepancies", icon: TriangleAlert },
      { label: "Alerts", href: "/dashboard/pharmacy/alerts", icon: Bell },
      { label: "Price prediction", id: "pharmacy-price-prediction", icon: BadgeDollarSign, notImplemented: true, visibleWith: "/dashboard/pharmacy" },
      { label: "Reports", id: "pharmacy-reports", icon: FileChartColumn, notImplemented: true, visibleWith: "/dashboard/pharmacy" },
    ],
  },
  {
    id: "intelligence",
    title: "Intelligence",
    items: [
      { label: "Event overview", href: "/dashboard/medicine-impact", icon: Earth },
      { label: "Events", href: "/dashboard/medicine-impact/events", icon: TriangleAlert },
      { label: "News", href: "/dashboard/medicine-impact/news", icon: Newspaper },
      { label: "Articles and sources", href: "/dashboard/medicine-impact/articles", icon: FileText },
      { label: "Medicine impact", href: "/dashboard/medicine-impact/analysis", icon: Pill },
      { label: "Demand", href: "/dashboard/medicine-impact/demand", icon: ChartLine },
      { label: "Event forecasts", href: "/dashboard/medicine-impact/forecasts", icon: TrendingUp },
      { label: "Pharmacy demand", href: "/dashboard/pharmacy/analytics", icon: TrendingUp },
      {
        label: "Forecast evaluation",
        href: "/dashboard/pharmacy/research",
        icon: FlaskConical,
        visibleWith: "/dashboard/pharmacy/analytics",
      },
    ],
  },
  {
    id: "admin",
    title: "Settings",
    items: [
      { label: "Warehouse setup", href: "/dashboard/warehouse/settings", icon: Building2 },
      { label: "Carton profiles", href: "/dashboard/warehouse/carton-profiles", icon: Package },
      { label: "Staff", href: "/dashboard/warehouse/staff", icon: UserCog },
      { label: "Pharmacy settings", href: "/dashboard/pharmacy/settings", icon: Settings },
    ],
  },
];

// Every route the role can open, according to lib/navigation.js.
function visibleHrefs(role) {
  const hrefs = new Set();
  for (const item of visibleNav(role)) {
    hrefs.add(item.href);
    for (const sub of item.items ?? []) hrefs.add(sub.href);
  }
  return hrefs;
}

// Whether lib/navigation.js shows this route to the role.
export function canSee(role, href) {
  return visibleHrefs(role).has(href);
}

// The sections and items a role can see; empty sections are dropped.
export function sectionsFor(role) {
  const hrefs = visibleHrefs(role);
  return NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => hrefs.has(item.visibleWith ?? item.href)),
  })).filter((section) => section.items.length > 0);
}

function matchesPath(pathname, path) {
  return pathname === path || pathname.startsWith(`${path}/`);
}

// The menu item a path belongs to: an exact match first, then the item
// whose route or `also` path is the longest prefix of it.
export function findNavItem(pathname) {
  let best = null;
  let bestLength = -1;
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (item.notImplemented) continue;
      if (item.href === pathname) return { section, item };
      for (const path of [item.href, ...(item.also ?? [])]) {
        if (path !== "/dashboard" && matchesPath(pathname, path) && path.length > bestLength) {
          best = { section, item };
          bestLength = path.length;
        }
      }
    }
  }
  return best;
}
