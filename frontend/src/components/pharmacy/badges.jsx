import { StatusBadge as Badge } from "@/components/app/status-badge";

// Colour names (red, amber, green, blue, violet, gray) map onto the shared
// tones; "data" marks sample or synthetic figures.
export function ToneBadge({ tone = "gray", className, children, ...props }) {
  return (
    <Badge tone={tone} className={className} {...props}>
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
    <ToneBadge tone="data" title="Computed from sales.source = 'synthetic_seed' sample history, not real transactions">
      {children}
    </ToneBadge>
  );
}
