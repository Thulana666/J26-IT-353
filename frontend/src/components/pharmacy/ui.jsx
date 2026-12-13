import { BadgeAlertIcon } from "lucide-react";
import { TONE_NOTE } from "@/components/status-tone";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { packagingLabel, productLabel } from "@/lib/pharmacy/format";
import { cn } from "@/lib/utils";

// Leading cell of item tables: the medicine first (name and strength), then
// brand and packaging; children add secondary details such as reference numbers.
export function ProductSummary({ product, fallback = "Unknown item", children }) {
  const details = product ? [product.brandName, packagingLabel(product)].filter(Boolean).join(" · ") : null;
  return (
    <div className="min-w-0">
      <div className="font-medium">{product ? productLabel(product) : <span className="italic">{fallback}</span>}</div>
      {details && <div className="text-xs text-muted-foreground">{details}</div>}
      {children}
    </div>
  );
}

// Small secondary reference such as a shipment or report number.
export function RefTag({ children, className }) {
  return <span className={cn("rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-muted-foreground", className)}>{children}</span>;
}

// Shown when a pharmacy page cannot load its data from the backend.
export function LoadError({ title = "Pharmacy data could not be loaded", message }) {
  return (
    <Alert variant="destructive">
      <BadgeAlertIcon size={16} aria-hidden="true" className="row-span-2 translate-y-0.5" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export function EmptyState({ title, children, className }) {
  return (
    <div className={cn("flex flex-col items-center gap-1 rounded-lg border border-dashed px-6 py-8 text-center text-sm text-muted-foreground", className)}>
      <p className="font-medium text-foreground">{title}</p>
      {children && <div className="max-w-md">{children}</div>}
    </div>
  );
}

// Explains that figures include synthetic seeded data (never real findings).
export function DataNote({ children, tone = "violet" }) {
  const tones = {
    violet: TONE_NOTE.neutral,
    amber: TONE_NOTE.warning,
    blue: TONE_NOTE.info,
  };
  return <div className={cn("rounded-lg border px-3 py-2 text-sm", tones[tone])}>{children}</div>;
}

export function DefinitionList({ items, className }) {
  return (
    <dl className={cn("grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm", className)}>
      {items
        .filter(([, value]) => value !== undefined)
        .map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="min-w-0 break-words">{value ?? "—"}</dd>
          </div>
        ))}
    </dl>
  );
}

export const statGrid = "grid gap-4 grid-cols-2 lg:grid-cols-4";
