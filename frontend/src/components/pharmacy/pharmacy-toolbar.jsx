"use client";

import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { IconButton } from "@/components/icon-button";
import { PharmacySwitcher } from "@/components/pharmacy/pharmacy-switcher";
import { ToneBadge } from "@/components/pharmacy/badges";
import { ROLES } from "@/lib/pharmacy/format";

// Bar above every pharmacy page: the pharmacy being worked in (a switcher for
// admins) and product search. Alert and to-receive counts are in the top
// bar's alerts menu.
export function PharmacyToolbar({ context }) {
  const { user, pharmacies, currentPharmacy: current, counts } = context;

  if (!user.canUsePharmacy) {
    return (
      <div className="rounded-lg border border-warning/25 bg-warning/8 px-4 py-3 text-sm text-foreground">
        {user.role === "warehouse_staff"
          ? "Warehouse dispatch, discrepancy resolution and return reception are handled in the warehouse application."
          : `Your role (${ROLES[user.role] ?? user.role}) has no access to the pharmacy module.`}{" "}
        Pharmacy pages need the pharmacy staff role{user.role === "pharmacy_staff" ? " and an assigned pharmacy" : ""}; an admin can set this
        in Pharmacy → Settings.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {user.isAdmin && pharmacies.length > 0 ? (
          <PharmacySwitcher pharmacies={pharmacies} currentId={current?.id} />
        ) : (
          current && <span className="truncate text-sm font-medium">{current.name}</span>
        )}
        {current?.code?.startsWith("SAMPLE") && <ToneBadge tone="data">Sample pharmacy</ToneBadge>}
        <ToneBadge tone="gray">{ROLES[user.role] ?? user.role}</ToneBadge>
      </div>

      <div className="flex items-center gap-2">
        {current && (
          <form action="/dashboard/pharmacy/inventory" className="flex w-full items-center gap-1 sm:w-auto" role="search">
            <Input name="q" placeholder="Search products, batches, barcodes" aria-label="Search inventory" className="h-8 w-full sm:w-64" />
            <IconButton label="Search" type="submit" variant="outline" size="icon-sm">
              <Search size={14} aria-hidden="true" />
            </IconButton>
          </form>
        )}
      </div>
    </div>
  );
}
