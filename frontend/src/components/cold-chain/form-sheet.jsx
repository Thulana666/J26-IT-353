"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Link2, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const ICONS = { plus: Plus, pencil: Pencil, link: Link2 };

// Lets the sheet's content keep it open, e.g. while a one-time device key is
// on screen: closing would unmount the form and lose the key.
const SheetHold = createContext(null);

// Keeps the surrounding FormSheet (if any) open while the caller is mounted.
export function useHoldSheetOpen() {
  const hold = useContext(SheetHold);
  useEffect(() => {
    if (!hold) return undefined;
    hold(1);
    return () => hold(-1);
  }, [hold]);
}

// A button that opens a form in a side sheet.
//   icon: "plus" | "pencil" | "link"
export function FormSheet({ label, icon, title, description, variant = "outline", size = "sm", children }) {
  const [open, setOpen] = useState(false);
  const [holds, setHolds] = useState(0);
  const hold = useCallback((delta) => setHolds((count) => count + delta), []);
  const Icon = ICONS[icon];
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && holds > 0) return;
        setOpen(next);
      }}
    >
      <SheetTrigger render={<Button variant={variant} size={size} />}>
        {Icon && <Icon aria-hidden="true" />}
        {label}
      </SheetTrigger>
      {/* Wider than the default sheet so two form fields fit side by side. */}
      <SheetContent className="gap-0" style={{ maxWidth: "34rem" }} showCloseButton={holds === 0}>
        <SheetHeader className="border-b pr-12">
          <SheetTitle>{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4">
          <SheetHold.Provider value={hold}>{children}</SheetHold.Provider>
        </div>
      </SheetContent>
    </Sheet>
  );
}
