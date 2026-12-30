import Link from "next/link";
import { LayoutDashboardIcon } from "lucide-react";
import { Brand } from "@/components/brand";
import { BackButton, MissingAddress } from "@/components/not-found-actions";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import styles from "./not-found.module.css";

export const metadata = {
  title: "Page not found | PharmaTwin",
};

// Shown for any address that does not exist, and wherever a page calls
// notFound() (an unknown organization, shipment or batch). Signed-out people
// who choose the dashboard are sent to sign in by the dashboard itself.
export default function NotFound() {
  return (
    <main className="relative isolate flex min-h-svh flex-col overflow-hidden bg-background">
      <div aria-hidden="true" className={cn("absolute inset-0 -z-10", styles.grid)} />

      <header className="flex items-center justify-between p-4 sm:px-6">
        <Link href="/dashboard" className="-m-1.5 rounded-lg p-1.5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
          <Brand />
        </Link>
        <ThemeToggle />
      </header>

      <section
        aria-labelledby="not-found-title"
        className="mx-auto flex w-full max-w-md min-w-0 flex-1 flex-col items-center justify-center gap-8 px-6 pb-16 text-center"
      >
        <Numerals />

        <div className="w-full min-w-0 space-y-3">
          <h1 id="not-found-title" className="text-3xl font-semibold tracking-tight text-balance">
            This page is out of stock
          </h1>
          <p className="text-pretty text-muted-foreground">
            We looked on every shelf. The address may be mistyped, or the page has moved.
          </p>
          <MissingAddress />
        </div>

        <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
          <Link href="/dashboard" className={cn(buttonVariants({ size: "lg" }), "h-11 sm:flex-1")}>
            <LayoutDashboardIcon aria-hidden="true" />
            Go to the dashboard
          </Link>
          <BackButton />
        </div>
      </section>
    </main>
  );
}

// "404" with a capsule for the 0.
function Numerals() {
  return (
    <div className={cn("relative flex items-center justify-center", styles.figure)}>
      <div aria-hidden="true" className={cn("absolute -inset-10 -z-10 rounded-full blur-2xl", styles.glow)} />
      <p className="sr-only">Error 404</p>
      <div aria-hidden="true" className="flex items-center gap-[0.06em] text-[clamp(6.5rem,26vw,10rem)] leading-none font-semibold tracking-tighter">
        <span>4</span>
        <Capsule />
        <span>4</span>
      </div>
    </div>
  );
}

function Capsule() {
  return (
    <span className="relative inline-flex h-[0.78em] w-[0.42em] flex-col items-center">
      <svg viewBox="0 0 48 120" className={cn("h-full w-full overflow-visible", styles.capsule)}>
        <g className={styles.top}>
          <path d="M4 58V24a20 20 0 0 1 40 0v34Z" fill="var(--primary)" />
          <rect x="11" y="12" width="6" height="34" rx="3" fill="white" opacity="0.35" />
        </g>
        <g className={styles.bottom}>
          <path d="M4 62h40v34a20 20 0 0 1-40 0Z" fill="var(--foreground)" opacity="0.9" />
          <rect x="11" y="68" width="6" height="26" rx="3" fill="var(--background)" opacity="0.25" />
        </g>
      </svg>
      <span className={cn("absolute -bottom-[0.1em] h-[0.05em] w-[0.45em] rounded-full bg-foreground/30 blur-[3px]", styles.shadow)} />
    </span>
  );
}
