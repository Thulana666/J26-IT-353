"use client";

import { ChevronDownIcon, Loader2Icon, PillIcon, ShieldCheckIcon, WarehouseIcon } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { setWorkspaceModeAction } from "@/app/dashboard/mode/actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const MODES = {
  platform: { label: "Platform admin", icon: ShieldCheckIcon },
  pharmacy: { label: "Pharmacy mode", icon: PillIcon },
  warehouse: { label: "Warehouse mode", icon: WarehouseIcon },
};

// Platform admin only: switch between the platform console and the test pharmacy
// or test warehouse workspace, without signing in to another account.
export function ModeSwitcher({ mode = "platform" }) {
  const [isPending, startTransition] = useTransition();
  const current = MODES[mode] ?? MODES.platform;
  const Icon = isPending ? Loader2Icon : current.icon;

  const choose = (next) => {
    if (next === mode) return;
    startTransition(async () => {
      const result = await setWorkspaceModeAction(next);
      if (result?.error) toast.error(result.error);
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant={mode === "platform" ? "outline" : "secondary"} size="sm" disabled={isPending} aria-label="Switch mode" />}
      >
        <Icon aria-hidden="true" className={isPending ? "animate-spin" : undefined} />
        <span className="hidden sm:inline">{isPending ? "Switching…" : current.label}</span>
        <ChevronDownIcon aria-hidden="true" className="opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>View the platform as</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={mode} onValueChange={choose}>
            {Object.entries(MODES).map(([value, { label, icon: ItemIcon }]) => (
              <DropdownMenuRadioItem key={value} value={value} disabled={isPending}>
                <ItemIcon aria-hidden="true" />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <p className="px-1.5 py-1 text-xs text-muted-foreground">
          Pharmacy and Warehouse mode open your own test organizations, with every action. Real organizations&apos; data stays private.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
