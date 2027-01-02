import { CircleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

// Shared empty, error and loading states. Pages show these instead of their
// own variants so a missing list or a failed request looks the same everywhere.

// Nothing to show. `children` explains why or what to do next; `action` is an
// optional button or link.
export function EmptyState({ title, children, action, className }) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-1.5 rounded-lg border border-dashed px-6 py-8 text-center text-sm text-muted-foreground",
        className
      )}
    >
      <p className="font-medium text-foreground">{title}</p>
      {children && <div className="max-w-md">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

// A request failed. `message` is the error text from the API.
export function ErrorState({ title = "Data could not be loaded", message, children, className }) {
  return (
    <Alert variant="destructive" className={className}>
      <CircleAlertIcon aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {message}
        {children}
      </AlertDescription>
    </Alert>
  );
}

// Placeholder rows for a table while it loads.
export function TableSkeleton({ rows = 6, columns = 4, className }) {
  return (
    <div aria-hidden="true" className={cn("overflow-hidden rounded-lg border", className)}>
      <div className="flex gap-4 border-b bg-muted/40 px-3 py-2.5">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className={cn("h-3", index === 0 ? "flex-[2]" : "flex-1")} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex items-center gap-4 border-b px-3 py-3 last:border-b-0">
          {Array.from({ length: columns }, (_, index) => (
            <Skeleton key={index} className={cn("h-4", index === 0 ? "flex-[2]" : "flex-1")} />
          ))}
        </div>
      ))}
    </div>
  );
}

// Whole-page placeholder: header, a row of figures and a table.
export function PageSkeleton({ stats = 4, rows = 6, columns = 5 }) {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-6">
      <div className="space-y-2 border-b pb-5">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      {stats > 0 && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: stats }, (_, index) => (
            <Skeleton key={index} className="h-20 rounded-xl" />
          ))}
        </div>
      )}
      <TableSkeleton rows={rows} columns={columns} />
    </div>
  );
}
