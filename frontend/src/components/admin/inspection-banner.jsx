import { EyeIcon } from "lucide-react";
import { endInspectionAction } from "@/app/dashboard/admin/inspection-actions";
import { Button } from "@/components/ui/button";
import { ORGANIZATION_TYPES } from "@/lib/access";

const time = (value) => new Date(value).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

// Shown on every dashboard page while the Main Admin inspects an organization.
export function InspectionBanner({ inspection }) {
  return (
    <div
      role="status"
      className="sticky top-14 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-warning/40 bg-warning/15 px-4 py-2 text-sm sm:px-6"
    >
      <EyeIcon className="size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <span className="font-semibold">Inspecting: {inspection.organizationName}</span>
        <span className="text-muted-foreground">
          {" "}
          · {ORGANIZATION_TYPES[inspection.organizationType] ?? inspection.organizationType} · read-only · ends at{" "}
          {time(inspection.expiresAt)}
        </span>
        <span className="block truncate text-xs text-muted-foreground">Reason: {inspection.reason}</span>
      </div>
      <form action={endInspectionAction}>
        <Button type="submit" size="sm" variant="outline">
          End inspection
        </Button>
      </form>
    </div>
  );
}
