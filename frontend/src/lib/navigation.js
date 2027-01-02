// Roles are those derived from the organization membership (lib/access.js).
const PHARMACY_ROLES = ["pharmacy_manager", "pharmacy_staff"];
// Cold-chain shipments are warehouse -> pharmacy deliveries run by the
// warehouse itself: both see them. Warehouse staff start monitoring at
// dispatch; the warehouse's admins run the drivers, trucks, sensor devices
// and trips. Drivers use the Driver Portal, not the dashboard.
const COLD_CHAIN_ROLES = ["warehouse_manager", "warehouse_staff", ...PHARMACY_ROLES];
const COLD_CHAIN_START_ROLES = ["warehouse_manager", "warehouse_staff"];
const COLD_CHAIN_MANAGER_ROLES = ["warehouse_manager"];
const WAREHOUSE_ROLES = ["warehouse_manager", "warehouse_staff"];
// Organization admins manage their own organization's staff.
const ORGANIZATION_ADMIN_ROLES = ["pharmacy_manager", "warehouse_manager"];
// Platform console: the platform admin reviews registrations, manages
// organizations, and sees platform totals and settings. No staff, and no
// pharmacy or warehouse records.
const MAIN_ADMIN = ["main_admin"];

// Sidebar navigation for the whole dashboard. Each system module is a
// top-level entry; modules with several pages list them under `items`.
export const dashboardNav = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: "layout-grid",
  },
  {
    title: "Platform administration",
    href: "/dashboard/admin",
    icon: "shield-check",
    description: "Registration review, organizations and the audit log.",
    items: [
      {
        title: "Registrations",
        href: "/dashboard/admin",
        icon: "shield-check",
        roles: MAIN_ADMIN,
        description: "Organizations waiting for approval, and platform totals.",
      },
      {
        title: "Organizations",
        href: "/dashboard/admin/organizations",
        icon: "pharmacy",
        roles: MAIN_ADMIN,
        description: "Every pharmacy and warehouse: details, status and history.",
      },
      {
        title: "Audit log",
        href: "/dashboard/admin/audit",
        icon: "history",
        roles: MAIN_ADMIN,
        description: "Registrations, approvals, status and setting changes.",
      },
    ],
  },
  {
    title: "Platform",
    href: "/dashboard/platform",
    icon: "shield-check",
    description: "Platform totals and settings.",
    items: [
      {
        title: "Overview",
        href: "/dashboard/platform",
        icon: "chart-column-increasing",
        roles: MAIN_ADMIN,
        description: "Totals across the platform. Counts only: no organization's records.",
      },
      {
        title: "Settings",
        href: "/dashboard/platform/settings",
        icon: "settings",
        roles: MAIN_ADMIN,
        description: "Whether new registrations need approval.",
      },
    ],
  },
  {
    title: "Medicine Impact",
    href: "/dashboard/medicine-impact",
    icon: "syringe",
    description: "Global event analysis and medicine demand forecasting for Sri Lanka.",
    items: [
      {
        title: "Events",
        href: "/dashboard/medicine-impact",
        icon: "earth",
        description: "Where events are reported in Sri Lanka, and which medicines they may raise demand for.",
      },
      {
        title: "Demand",
        href: "/dashboard/medicine-impact/demand",
        icon: "trending-up",
        description: "Recorded medicine sales and expected demand for the next 7, 14 and 30 days.",
      },
      {
        title: "News and sources",
        href: "/dashboard/medicine-impact/news",
        icon: "badge-alert",
        description: "Analysed news, the events grouped from it, and every collected article.",
      },
    ],
  },
  {
    title: "Cold Chain",
    href: "/dashboard/cold-chain",
    icon: "thermometer",
    description: "IoT temperature, humidity and GPS tracking of shipments in transit, with alerts and risk prediction.",
    items: [
      {
        title: "Shipments",
        href: "/dashboard/cold-chain",
        icon: "thermometer",
        roles: COLD_CHAIN_ROLES,
        description: "Live trips: allocation, current conditions, location, alerts and predicted risk.",
      },
      {
        title: "Create shipment",
        href: "/dashboard/cold-chain/start",
        icon: "package-plus",
        roles: COLD_CHAIN_START_ROLES,
        description: "Take over a shipment the warehouse dispatched and set its temperature limits.",
      },
      {
        title: "Drivers",
        href: "/dashboard/cold-chain/drivers",
        icon: "id-card",
        roles: COLD_CHAIN_MANAGER_ROLES,
        description: "Drivers, their licences and availability.",
      },
      {
        title: "Trucks",
        href: "/dashboard/cold-chain/trucks",
        icon: "truck",
        roles: COLD_CHAIN_MANAGER_ROLES,
        description: "Trucks, refrigeration ranges, installed sensors and availability.",
      },
      {
        title: "History",
        href: "/dashboard/cold-chain/history",
        icon: "history",
        roles: COLD_CHAIN_ROLES,
        description: "Delivered shipments with temperature, humidity, risk and alert summaries.",
      },
      {
        title: "Devices",
        href: "/dashboard/cold-chain/devices",
        icon: "cpu",
        roles: COLD_CHAIN_MANAGER_ROLES,
        description: "ESP32 loggers and simulators: registration, keys and status.",
      },
    ],
  },
  {
    title: "Warehouse",
    href: "/dashboard/warehouse",
    icon: "warehouse",
    description: "FEFO inventory, QR batch tracking, pharmacy order fulfilment and storage allocation.",
    items: [
      {
        title: "Overview",
        href: "/dashboard/warehouse",
        icon: "layout-grid",
        roles: WAREHOUSE_ROLES,
        description: "Current warehouse stock, expiry alerts, capacity, orders and recent movements.",
      },
      {
        title: "Orders",
        href: "/dashboard/warehouse/orders",
        icon: "file-text",
        roles: WAREHOUSE_ROLES,
        description: "Pharmacy orders: reserve stock (FEFO), verify picks, dispatch and track receipt.",
      },
      {
        title: "Inventory",
        href: "/dashboard/warehouse/inventory",
        icon: "activity",
        roles: WAREHOUSE_ROLES,
        description: "Stock by batch and storage location, earliest expiry first.",
      },
      {
        title: "FEFO",
        href: "/dashboard/warehouse/fefo",
        icon: "calendar-days",
        roles: WAREHOUSE_ROLES,
        description: "Expiry alerts, First-Expiry-First-Out picking and compliance.",
      },
      {
        title: "QR Scan",
        href: "/dashboard/warehouse/qr",
        icon: "qr-code",
        roles: WAREHOUSE_ROLES,
        description: "Scan or type a batch label to see the batch and move its stock.",
      },
      {
        title: "Receive & Allocate",
        href: "/dashboard/warehouse/allocation",
        icon: "chart-bar-increasing",
        roles: WAREHOUSE_ROLES,
        description: "Register incoming batches and get recommended storage locations.",
      },
      {
        title: "Storage",
        href: "/dashboard/warehouse/storage",
        icon: "map-pin",
        roles: WAREHOUSE_ROLES,
        description: "Zones, racks and storage locations with their capacity and contents.",
      },
      {
        title: "Discrepancies",
        href: "/dashboard/warehouse/discrepancies",
        icon: "badge-alert",
        roles: WAREHOUSE_ROLES,
        description: "Missing, damaged or incorrect items reported by pharmacies on delivered shipments.",
      },
      {
        title: "Returns",
        href: "/dashboard/warehouse/returns",
        icon: "refresh-cw",
        roles: WAREHOUSE_ROLES,
        description: "Returns from pharmacies: approve, reject and receive into warehouse locations.",
      },
      {
        title: "Movements",
        href: "/dashboard/warehouse/movements",
        icon: "activity",
        roles: WAREHOUSE_ROLES,
        description: "History of receipts, transfers, dispatches, adjustments, disposals and scans.",
      },
      {
        title: "Configuration",
        href: "/dashboard/warehouse/settings",
        icon: "settings",
        // Editing is for the warehouse's admins; the page says so to staff.
        roles: WAREHOUSE_ROLES,
        description: "Warehouses, zones, racks, storage locations and medicines.",
      },
      {
        title: "Carton Dimension Profiles",
        href: "/dashboard/warehouse/carton-profiles",
        icon: "settings",
        // Editing is for the warehouse's admins, as above.
        roles: WAREHOUSE_ROLES,
        description: "Shipping carton sizes and the carton of each medicine, used to check what fits on a shelf.",
      },
    ],
  },
  {
    title: "Pharmacy",
    href: "/dashboard/pharmacy",
    icon: "pharmacy",
    description: "Pharmacy stock, receiving, POS billing, returns and rule-based reorder recommendations.",
    // Sub-pages with `roles` are shown only to those roles (see visibleNav()).
    items: [
      {
        title: "Overview",
        href: "/dashboard/pharmacy",
        icon: "pharmacy",
        roles: PHARMACY_ROLES,
        description: "Stock value, low stock, near expiry, shipments, today's sales and reorder recommendations.",
      },
      {
        title: "Inventory",
        href: "/dashboard/pharmacy/inventory",
        icon: "activity",
        roles: PHARMACY_ROLES,
        description: "Products with batch-level quantities, expiry dates, manufacturers and stock status.",
      },
      {
        title: "Receiving",
        href: "/dashboard/pharmacy/receiving",
        icon: "qr-code",
        roles: PHARMACY_ROLES,
        description: "Check delivered shipments against the order, confirm receipt or report disputed items.",
      },
      {
        title: "Discrepancies",
        href: "/dashboard/pharmacy/discrepancies",
        icon: "badge-alert",
        roles: PHARMACY_ROLES,
        description: "Missing, excess, damaged or incorrect items reported to the warehouse.",
      },
      {
        title: "Sales / POS",
        href: "/dashboard/pharmacy/pos",
        icon: "shopping-cart",
        roles: PHARMACY_ROLES,
        description: "Scan medicines, bill customers and update stock, with FEFO batch suggestions.",
      },
      {
        title: "Orders",
        href: "/dashboard/pharmacy/orders",
        icon: "chart-bar-increasing",
        roles: PHARMACY_ROLES,
        description: "Order from the warehouse with recommended reorder quantities (Q*).",
      },
      {
        title: "Returns",
        href: "/dashboard/pharmacy/returns",
        icon: "refresh-cw",
        roles: PHARMACY_ROLES,
        description: "Return expired, damaged or excess stock to the warehouse.",
      },
      {
        title: "Analytics",
        href: "/dashboard/pharmacy/analytics",
        icon: "trending-up",
        roles: PHARMACY_ROLES,
        description: "Burn rate, stock cover, moving-average demand and recommended Q*.",
      },
      {
        title: "Alerts",
        href: "/dashboard/pharmacy/alerts",
        icon: "bell",
        roles: PHARMACY_ROLES,
        description: "Low stock, reorder, near-expiry and expired stock.",
      },

      {
        title: "Settings",
        href: "/dashboard/pharmacy/settings",
        icon: "settings",
        roles: PHARMACY_ROLES,
        description: "Pharmacy profile, reorder thresholds, and lead times.",
      },
    ],
  },
  {
    title: "Staff",
    href: "/dashboard/organization/members",
    icon: "users",
    description: "Your organization's staff: add people, change roles, suspend or remove them.",
    items: [
      {
        title: "Staff",
        href: "/dashboard/organization/members",
        icon: "users",
        roles: ORGANIZATION_ADMIN_ROLES,
        description: "Your organization's staff: add people, change roles, suspend or remove them.",
      },
    ],
  },
];

// Finds the nav entry for a path, plus its parent module when it's a sub-page.
// Pages that are not in the menu (e.g. a batch's detail page) fall back to
// their module.
export function getNavItem(pathname) {
  for (const item of dashboardNav) {
    const child = item.items?.find((sub) => sub.href === pathname);
    if (child) return { ...child, parent: item };
    if (item.href === pathname) return item;
  }
  return dashboardNav.find((item) => item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
}

// The navigation a role can use: sub-pages with `roles` are shown only to
// those roles; a module whose own page is hidden opens its first visible page.
export function visibleNav(role) {
  return dashboardNav
    .map((item) => {
      if (!item.items) return item;
      const items = item.items.filter((sub) => !sub.roles || sub.roles.includes(role));
      if (items.length === 0) return null;
      const href = items.some((sub) => sub.href === item.href) ? item.href : items[0].href;
      return { ...item, href, items };
    })
    .filter(Boolean);
}

export function isActivePath(pathname, href) {
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
