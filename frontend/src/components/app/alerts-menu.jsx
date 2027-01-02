"use client";

import { BellIcon } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { TONE_TEXT } from "@/components/status-tone";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const COUNT_CLASS = {
  danger: "bg-destructive text-destructive-foreground",
  warning: "bg-warning text-warning-foreground",
};

// Top-bar alerts menu. items: [{ id, label, detail, count, tone, href, alert, error }]
// Only items with `alert` add to the number on the bell.
export function AlertsMenu({ items }) {
  const alertItems = items.filter((item) => item.alert && item.count > 0);
  const total = alertItems.reduce((sum, item) => sum + item.count, 0);
  const urgent = alertItems.some((item) => item.tone === "danger");
  const label = total > 0 ? `Alerts: ${total} open` : "Alerts: none open";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label={label} className="relative" />}
      >
        <BellIcon className="size-4" aria-hidden="true" />
        {total > 0 && (
          <span
            className={cn(
              "absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 text-[10px] leading-4 font-semibold tabular-nums",
              urgent ? COUNT_CLASS.danger : COUNT_CLASS.warning
            )}
            aria-hidden="true"
          >
            {total > 99 ? "99+" : total}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{total > 0 ? `${total} open alerts` : "No open alerts"}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {items.map((item) => (
          <DropdownMenuItem
            key={item.id}
            render={<Link href={item.href} />}
            className="flex items-start justify-between gap-3 py-2"
          >
            <span className="grid min-w-0 gap-0.5">
              <span className="truncate text-sm text-foreground">{item.label}</span>
              {item.error ? (
                <span className="text-xs text-muted-foreground">Could not be loaded</span>
              ) : (
                item.detail && <span className="truncate text-xs text-muted-foreground">{item.detail}</span>
              )}
            </span>
            {!item.error && (
              <span
                className={cn(
                  "shrink-0 text-sm font-semibold tabular-nums",
                  item.count > 0 ? TONE_TEXT[item.tone] : "text-muted-foreground"
                )}
              >
                {item.count}
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Placeholder while the counts load.
export function AlertsMenuPlaceholder() {
  return (
    <Button variant="ghost" size="icon" aria-label="Alerts loading" disabled>
      <BellIcon className="size-4" aria-hidden="true" />
    </Button>
  );
}
