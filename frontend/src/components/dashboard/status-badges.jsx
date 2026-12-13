import { ArrowDownRightIcon, ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";
import { TONE_BADGE } from "@/components/status-tone";
import { Badge } from "@/components/ui/badge";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

const LEVEL_STYLES = {
  critical: TONE_BADGE.critical,
  high: TONE_BADGE.danger,
  medium: TONE_BADGE.warning,
  low: TONE_BADGE.success,
};

const STATUS_STYLES = {
  // Events
  active: TONE_BADGE.danger,
  monitoring: TONE_BADGE.info,
  resolved: TONE_BADGE.neutral,
  // Article processing (NLP pipeline)
  pending: TONE_BADGE.neutral,
  processing: TONE_BADGE.info,
  processed: TONE_BADGE.success,
  failed: TONE_BADGE.danger,
};

// Severity / impact / relevance levels: critical, high, medium, low.
export function LevelBadge({ level }) {
  return (
    <Badge className={cn("capitalize", LEVEL_STYLES[level])} variant="secondary">
      {level}
    </Badge>
  );
}

export function StatusBadge({ status }) {
  return (
    <Badge className={cn("capitalize", STATUS_STYLES[status])} variant="secondary">
      {status}
    </Badge>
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
