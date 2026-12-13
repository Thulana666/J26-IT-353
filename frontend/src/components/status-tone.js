// Shared colour recipes for status badges, notes and inline status text.
// Every module maps its own statuses onto these tones, so a "warning" looks
// the same on the warehouse, pharmacy and cold-chain pages, in both themes.

// Soft fill + coloured text: badges and small chips.
export const TONE_BADGE = {
  neutral: "bg-muted text-muted-foreground",
  primary: "bg-primary/12 text-primary dark:bg-primary/15",
  info: "bg-info/12 text-info dark:bg-info/15",
  success: "bg-success/12 text-success dark:bg-success/15",
  warning: "bg-warning/14 text-warning dark:bg-warning/15",
  danger: "bg-destructive/12 text-destructive dark:bg-destructive/15",
  // Strongest level: solid fill, reserved for critical items.
  critical: "bg-destructive text-destructive-foreground",
  // Marks sample, synthetic or simulated data: dashed outline, no fill.
  data: "border-dashed border-muted-foreground/40 bg-transparent text-muted-foreground",
};

// Older colour names used by the status maps in lib/*/format.js.
const TONE_ALIASES = {
  red: "danger",
  orange: "danger",
  amber: "warning",
  green: "success",
  blue: "info",
  sky: "info",
  violet: "primary",
  gray: "neutral",
};

// A tone name from any module (new or old colour name) as a TONE_BADGE key.
export function toTone(tone) {
  if (tone && TONE_BADGE[tone]) return tone;
  return TONE_ALIASES[tone] ?? "neutral";
}

// Coloured text only: inline values such as a temperature or a count.
export const TONE_TEXT = {
  neutral: "text-muted-foreground",
  primary: "text-primary",
  info: "text-info",
  success: "text-success",
  warning: "text-warning",
  danger: "text-destructive",
  critical: "text-destructive",
};

// Bordered note / callout background.
export const TONE_NOTE = {
  neutral: "border-border bg-muted/50 text-foreground",
  info: "border-info/25 bg-info/8 text-foreground",
  success: "border-success/25 bg-success/8 text-foreground",
  warning: "border-warning/30 bg-warning/8 text-foreground",
  danger: "border-destructive/25 bg-destructive/8 text-foreground",
};

// Solid fill for bars, dots and meters.
export const TONE_FILL = {
  neutral: "bg-muted-foreground/40",
  primary: "bg-primary",
  info: "bg-info",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  critical: "bg-destructive",
};
