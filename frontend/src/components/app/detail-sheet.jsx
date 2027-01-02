"use client";

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";

// Side panel with the details of one record (a batch, a shipment...). It only
// shows data the page already loaded; `footer` holds links or actions such as
// "Open full page". Controlled: the caller owns `open`.
export function DetailSheet({ open, onOpenChange, title, description, footer, children }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 sm:max-w-lg">
        <SheetHeader className="border-b pr-12">
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <SheetFooter className="flex-row flex-wrap justify-end border-t">{footer}</SheetFooter>}
      </SheetContent>
    </Sheet>
  );
}

// Label and value pairs for a detail panel.
export function DetailList({ items }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,max-content)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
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
