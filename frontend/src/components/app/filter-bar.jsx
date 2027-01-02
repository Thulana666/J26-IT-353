import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";

// GET form of list filters shown directly above a table. The fields are the
// children; Apply submits them as search params, Clear goes back to `clearHref`.
export function FilterBar({ clearHref, children, hasFilters = true }) {
  return (
    <form method="get" role="search" className="flex flex-wrap items-end gap-2">
      {children}
      <div className="flex items-center gap-1">
        <Button type="submit" variant="outline">
          Apply
        </Button>
        {hasFilters && (
          <Link href={clearHref} className={buttonVariants({ variant: "ghost" })}>
            Clear
          </Link>
        )}
      </div>
    </form>
  );
}
