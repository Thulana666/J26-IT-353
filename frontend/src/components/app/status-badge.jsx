import { TONE_BADGE, toTone } from "@/components/status-tone";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// The one status badge of the application. Every module maps its own states
// onto a tone (neutral, primary, info, success, warning, danger, critical,
// data), so the same meaning looks the same on every page.
export function StatusBadge({ tone = "neutral", className, children, ...props }) {
  return (
    <Badge variant="secondary" className={cn(TONE_BADGE[toTone(tone)], className)} {...props}>
      {children}
    </Badge>
  );
}

// Operational states shared across modules: [label, tone].
export const STATUSES = {
  in_stock: ["In stock", "success"],
  low_stock: ["Low stock", "warning"],
  out_of_stock: ["Out of stock", "danger"],
  expiring_soon: ["Expiring soon", "warning"],
  expired: ["Expired", "critical"],
  in_transit: ["In transit", "info"],
  delayed: ["Delayed", "warning"],
  delivered: ["Delivered", "success"],
  temperature_breach: ["Temperature breach", "danger"],
  critical: ["Critical", "critical"],
  warning: ["Warning", "warning"],
};

// <NamedStatus status="low_stock" /> ; `label` overrides the text.
export function NamedStatus({ status, label, ...props }) {
  const [text, tone] = STATUSES[status] ?? [status ?? "Unknown", "neutral"];
  return (
    <StatusBadge tone={tone} {...props}>
      {label ?? text}
    </StatusBadge>
  );
}
