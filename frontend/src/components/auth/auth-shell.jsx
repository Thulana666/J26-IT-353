import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";

// Layout shared by the staff and driver sign-in pages and the signup page.
export function AuthShell({ children }) {
  return (
    <main className="relative flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-6">
      <ThemeToggle className="absolute top-4 right-4" />
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Brand className="self-center text-lg" />
        {children}
      </div>
    </main>
  );
}
