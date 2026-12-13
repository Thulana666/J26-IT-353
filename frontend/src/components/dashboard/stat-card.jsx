import Link from "next/link";
import { TONE_TEXT } from "@/components/status-tone";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

// One headline figure: label (with optional icon), value, and a short hint.
// `tone` colours the value (e.g. "danger" when it needs attention); `href`
// makes the whole card a link to the page behind the figure.
export function StatCard({ label, value, hint, icon: Icon, tone, href }) {
  const card = (
    <Card size="sm" className={cn(href && "h-full transition-colors hover:bg-muted/40")}>
      <CardHeader className="gap-1.5">
        <CardDescription className="flex items-center gap-2 text-xs font-medium">
          {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
          {label}
        </CardDescription>
        <CardTitle className={cn("text-2xl font-semibold tabular-nums", tone && TONE_TEXT[tone])}>{value}</CardTitle>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardHeader>
    </Card>
  );
  if (!href) return card;
  return (
    <Link href={href} className="rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
      {card}
    </Link>
  );
}
