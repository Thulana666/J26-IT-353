import { StatusBadge as SharedBadge } from "@/components/app/status-badge";
import {
  EXPIRY_LABELS,
  MEASUREMENT_SOURCE_LABELS,
  MOVEMENT_LABELS,
  ORDER_STAGE_LABELS,
  PHYSICAL_STATUS_LABELS,
  PICK_STATUS_LABELS,
  SCAN_RESULT_LABELS,
  STORAGE_LABELS,
  daysLabel,
} from "@/lib/warehouse/format";

function ToneBadge({ tone, title, children }) {
  return (
    <SharedBadge tone={tone} title={title}>
      {children}
    </SharedBadge>
  );
}

const EXPIRY_TONES = { expired: "critical", critical: "danger", near_expiry: "warning", ok: "success" };

// expiry = { status, daysToExpiry } from the API.
export function ExpiryBadge({ expiry, showDays = false }) {
  if (!expiry) return null;
  return (
    <ToneBadge tone={EXPIRY_TONES[expiry.status]} title={daysLabel(expiry.daysToExpiry)}>
      {EXPIRY_LABELS[expiry.status]}
      {showDays && ` · ${daysLabel(expiry.daysToExpiry)}`}
    </ToneBadge>
  );
}

const BATCH_TONES = { active: "green", quarantined: "amber", recalled: "red", disposed: "neutral" };

export function BatchStatusBadge({ status }) {
  return (
    <ToneBadge tone={BATCH_TONES[status] ?? "neutral"}>
      <span className="capitalize">{status}</span>
    </ToneBadge>
  );
}

const MOVEMENT_TONES = { receive: "success", transfer: "info", dispatch: "primary", adjustment: "warning", disposal: "danger" };

export function MovementBadge({ type }) {
  return <ToneBadge tone={MOVEMENT_TONES[type] ?? "neutral"}>{MOVEMENT_LABELS[type] ?? type}</ToneBadge>;
}

// FEFO compliance of a dispatch: true, false (override) or null (not a dispatch).
export function FefoBadge({ compliant, reason }) {
  if (compliant === true) return <ToneBadge tone="green">FEFO</ToneBadge>;
  if (compliant === false) {
    return (
      <ToneBadge tone="warning" title={reason ?? undefined}>
        FEFO override
      </ToneBadge>
    );
  }
  return null;
}

const STORAGE_TONES = { ambient: "neutral", cool: "info", refrigerated: "info", frozen: "info" };

export function StorageBadge({ condition, isControlled = false, isSecure = false }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <ToneBadge tone={STORAGE_TONES[condition] ?? "neutral"}>{STORAGE_LABELS[condition] ?? condition}</ToneBadge>
      {isControlled && <ToneBadge tone="red">Controlled</ToneBadge>}
      {isSecure && <ToneBadge tone="neutral">Secure</ToneBadge>}
    </span>
  );
}

export function ZoneTypeBadge({ zoneType }) {
  return zoneType === "quarantine" ? <ToneBadge tone="amber">Quarantine</ToneBadge> : null;
}

const PHYSICAL_TONES = { validated: "success", not_validated: "warning", exceeded: "danger", not_configured: "neutral" };

export function PhysicalStatusBadge({ status }) {
  return <ToneBadge tone={PHYSICAL_TONES[status] ?? "neutral"}>{PHYSICAL_STATUS_LABELS[status] ?? status}</ToneBadge>;
}

const SOURCE_TONES = { demo: "warning", preset: "neutral", custom: "neutral", verified: "success" };

export function MeasurementSourceBadge({ source }) {
  if (!source) return null;
  return <ToneBadge tone={SOURCE_TONES[source]}>{MEASUREMENT_SOURCE_LABELS[source] ?? source}</ToneBadge>;
}

const STAGE_TONES = { pending: "warning", processing: "info", ready: "primary", in_transit: "info", received: "success", cancelled: "neutral" };

export function OrderStageBadge({ stage }) {
  return <ToneBadge tone={STAGE_TONES[stage] ?? "neutral"}>{ORDER_STAGE_LABELS[stage] ?? stage}</ToneBadge>;
}

const PICK_TONES = { reserved: "warning", picked: "success", dispatched: "primary", released: "neutral" };

export function PickStatusBadge({ status }) {
  return <ToneBadge tone={PICK_TONES[status] ?? "neutral"}>{PICK_STATUS_LABELS[status] ?? status}</ToneBadge>;
}

// Discrepancy reports, returns, shipments and integration handoffs.
const STATUS_TONES = {
  open: "red",
  acknowledged: "amber",
  resolved: "green",
  pending: "amber",
  approved: "sky",
  rejected: "neutral",
  received: "green",
  in_transit: "sky",
  received_with_discrepancies: "orange",
  sent: "green",
  failed: "red",
  skipped: "neutral",
};

export function StatusBadge({ status, label }) {
  return (
    <ToneBadge tone={STATUS_TONES[status] ?? "neutral"}>
      <span className="capitalize">{label ?? status.replaceAll("_", " ")}</span>
    </ToneBadge>
  );
}

export function ScanResultBadge({ result }) {
  return <ToneBadge tone={result === "ok" ? "green" : "red"}>{SCAN_RESULT_LABELS[result] ?? result}</ToneBadge>;
}
