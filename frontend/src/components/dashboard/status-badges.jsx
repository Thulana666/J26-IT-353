import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";
import { StatusBadge as ToneBadge } from "@/components/app/status-badge";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

const LEVEL_TONES = { critical: "critical", high: "danger", medium: "warning", low: "success" };

const STATUS_TONES = {
  // Events
  active: "danger",
  monitoring: "info",
  resolved: "neutral",
  // Article processing (NLP pipeline)
  pending: "neutral",
  processing: "info",
  processed: "success",
  failed: "danger",
};

// Severity / impact / relevance levels: critical, high, medium, low.
export function LevelBadge({ level }) {
  return (
    <ToneBadge tone={LEVEL_TONES[level]} className="capitalize">
      {level}
    </ToneBadge>
  );
}

export function StatusBadge({ status }) {
  return (
    <ToneBadge tone={STATUS_TONES[status]} className="capitalize">
      {status}
    </ToneBadge>
  );
}

// Percentage change with an up/down arrow. Up means more demand (warning),
// down means less (info); neither is good or bad on its own.
export function ChangeBadge({ value }) {
  const Icon = value > 0 ? ArrowUpRightIcon : value < 0 ? ArrowDownRightIcon : ArrowRightIcon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 font-medium tabular-nums",
        value > 0 && "text-warning",
        value < 0 && "text-info",
        value === 0 && "text-muted-foreground"
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {formatPercent(value)}
    </span>
  );
}
