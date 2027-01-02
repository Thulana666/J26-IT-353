import { FlaskConicalIcon } from "lucide-react";

// Shown on every dashboard page while the platform admin is in Pharmacy or
// Warehouse mode: the data on screen belongs to a test organization.
export function TestModeBanner({ organization }) {
  return (
    <div role="status" className="border-b bg-amber-50 px-4 py-2 text-sm text-amber-950 sm:px-6 dark:bg-amber-950/40 dark:text-amber-100">
      <div className="mx-auto flex max-w-[1440px] items-center gap-2">
        <FlaskConicalIcon className="size-4 shrink-0" aria-hidden="true" />
        <span>
          <span className="font-medium">Test mode:</span> you are working in {organization.name} as its admin. Everything here is
          test data. Use the mode menu at the top to switch back to Platform admin.
        </span>
      </div>
    </div>
  );
}
