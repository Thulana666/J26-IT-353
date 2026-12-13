import {
  Activity,
  BadgeAlert,
  Bell,
  CalendarDays,
  ChartBarIncreasing,
  ChartColumnIncreasing,
  Cpu,
  Earth,
  FileText,
  History,
  IdCard,
  LayoutGrid,
  MapPin,
  PackagePlus,
  PillBottle,
  Play,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Syringe,
  Thermometer,
  TrendingUp,
  Truck,
  Users,
  Warehouse,
} from "lucide-react";
import { cn } from "@/lib/utils";

// Navigation entries name their icon (a string), so the nav config stays
// serialisable for Server Components.
const ICONS = {
  "activity": Activity,
  "badge-alert": BadgeAlert,
  "bell": Bell,
  "calendar-days": CalendarDays,
  "chart-bar-increasing": ChartBarIncreasing,
  "chart-column-increasing": ChartColumnIncreasing,
  "cpu": Cpu,
  "earth": Earth,
  "file-text": FileText,
  "history": History,
  "id-card": IdCard,
  "layout-grid": LayoutGrid,
  "map-pin": MapPin,
  "package-plus": PackagePlus,
  "pharmacy": PillBottle,
  "play": Play,
  "qr-code": QrCode,
  "refresh-cw": RefreshCw,
  "settings": Settings,
  "shield-check": ShieldCheck,
  "shopping-cart": ShoppingCart,
  "syringe": Syringe,
  "thermometer": Thermometer,
  "trending-up": TrendingUp,
  "truck": Truck,
  "users": Users,
  "warehouse": Warehouse,
};

export function NavIcon({ name, className, ...props }) {
  const Icon = ICONS[name] ?? (typeof name === "function" ? name : null);
  if (!Icon) return null;
  return <Icon aria-hidden="true" className={cn("size-4", className)} {...props} />;
}
