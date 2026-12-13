import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Badge tones for the dark dashboard, matching components/dashboard/status-badges.jsx.
const TONES = {
  red: "bg-destructive/15 text-destructive",
  amber: "bg-warning/15 text-warning",
  green: "bg-success/15 text-success",
  blue: "bg-info/15 text-info",
  violet: "bg-chart-4/15 text-chart-4",
  gray: "bg-muted text-muted-foreground",
};

export function ToneBadge({ tone = "gray", className, children, ...props }) {
  return (
    <Badge variant="secondary" className={cn(TONES[tone] ?? TONES.gray, className)} {...props}>
      {children}
    </Badge>
  );
}

// map: { value: [label, tone] } from lib/cold-chain/format.js
export function MapBadge({ map, value, className, title }) {
  const [label, tone] = map[value] ?? [value ?? "—", "gray"];
  return (
    <ToneBadge tone={tone} className={className} title={title}>
      {label}
    </ToneBadge>
  );
}

// Simulated readings are never presented as real sensor data.
export function TestDataBadge() {
  return (
    <ToneBadge tone="violet" title="Readings from a development simulator device, not real sensor data">
      Test data
    </ToneBadge>
  );
}

// The rule-based predictor is a temporary stand-in for the trained model.
export function PrototypeBadge() {
  return (
    <ToneBadge tone="amber" title="Rule-based prototype used until the CNN-LSTM model is trained">
      Prototype prediction · temporary model
    </ToneBadge>
  );
}
