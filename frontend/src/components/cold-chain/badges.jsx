import { StatusBadge } from "@/components/app/status-badge";

// Colour names from lib/cold-chain/format.js map onto the shared tones.
export function ToneBadge({ tone = "gray", className, children, ...props }) {
  return (
    <StatusBadge tone={tone} className={className} {...props}>
      {children}
    </StatusBadge>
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
    <ToneBadge tone="data" title="Readings from a development simulator device, not real sensor data">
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
