import { Badge } from "@/components/ui/badge";

// Title block shown at the top of every dashboard page: one title, a short
// description, and the page's actions on the right (primary action last).
// `mock` marks pages that still show sample data instead of database rows.
export function PageHeader({ title, description, mock = true, children }) {
  return (
    <div className="flex flex-col gap-4 border-b pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
          {mock && (
            <Badge
              variant="outline"
              className="border-warning/40 text-warning"
              title="This page shows sample data, not collected or predicted values."
            >
              Sample data
            </Badge>
          )}
        </div>
        {description && (
          <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {children && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>
      )}
    </div>
  );
}
