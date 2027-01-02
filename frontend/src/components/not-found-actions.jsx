"use client";

import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

// The address that was asked for, so a typo is easy to spot.
export function MissingAddress() {
  const pathname = usePathname();
  if (!pathname || pathname === "/") return null;
  return (
    <p className="inline-block max-w-full truncate rounded-md bg-muted px-2 py-1 font-mono text-xs text-muted-foreground" title={pathname}>
      {pathname}
    </p>
  );
}

// Back to where the person came from; to the dashboard when there is nowhere to go back to.
export function BackButton() {
  const router = useRouter();
  return (
    <Button
      type="button"
      variant="outline"
      size="lg"
      className="h-11 w-full bg-background/60 backdrop-blur sm:w-auto sm:flex-1"
      onClick={() => (window.history.length > 1 ? router.back() : router.push("/dashboard"))}
    >
      <ArrowLeftIcon aria-hidden="true" />
      Go back
    </Button>
  );
}
