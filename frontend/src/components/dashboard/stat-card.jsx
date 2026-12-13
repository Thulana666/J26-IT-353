import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

// One headline figure: label (with optional icon), value, and a short hint.
export function StatCard({ label, value, hint, icon: Icon }) {
  return (
    <Card size="sm">
      <CardHeader className="gap-1.5">
        <CardDescription className="flex items-center gap-2 text-xs font-medium">
          {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
          {label}
        </CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{value}</CardTitle>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardHeader>
    </Card>
  );
}
