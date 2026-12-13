import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

import { cn } from "@/lib/utils";

// Layout shared by the staff and driver sign-in pages, the signup page and
// the account status page. wide: room for the registration forms.
export function AuthShell({ children, wide = false }) {
  return (
    <main className="relative flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-6">
      <ThemeToggle className="absolute top-4 right-4" />
      <div className={cn("flex w-full flex-col gap-6", wide ? "max-w-xl" : "max-w-sm")}>
        <Brand className="self-center text-lg" />
        {children}
      </div>
    </main>
  );
}
