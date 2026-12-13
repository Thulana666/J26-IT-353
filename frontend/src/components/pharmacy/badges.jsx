import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const TONES = {
  red: "border-destructive/25 bg-destructive/8 text-destructive",
  amber: "border-warning/25 bg-warning/8 text-warning",
  green: "border-success/25 bg-success/8 text-success",
  blue: "border-info/25 bg-info/8 text-info",
  violet: "border-chart-4/25 bg-chart-4/8 text-chart-4",
  gray: "border-border bg-muted text-muted-foreground",
};

export function ToneBadge({ tone = "gray", className, children, ...props }) {
  return (
    <Badge variant="outline" className={cn(TONES[tone] ?? TONES.gray, className)} {...props}>
      {children}
    </Badge>
  );
}

// map: { value: [label, tone] } from lib/pharmacy/format.js
export function StatusBadge({ map, value, className }) {
  const [label, tone] = map[value] ?? [value ?? "—", "gray"];
  return (
    <ToneBadge tone={tone} className={className}>
      {label}
    </ToneBadge>
  );
}

// Marks values computed from synthetic (seeded) data or provisional models.
export function SyntheticBadge({ children = "Synthetic data" }) {
  return (
    <ToneBadge tone="violet" title="Computed from sales.source = 'synthetic_seed' sample history, not real transactions">
      {children}
    </ToneBadge>
  );
}
