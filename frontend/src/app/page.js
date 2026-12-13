import Link from "next/link";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

// What each module does, in the order a medicine moves through the system.
const MODULES = [
  {
    title: "Medicine Impact",
    text: "Reads Sri Lankan and global health news, detects events such as outbreaks and floods, and links them to medicine demand.",
  },
  {
    title: "Warehouse",
    text: "Tracks stock by batch and location, picks First-Expiry-First-Out and fulfils pharmacy orders with QR-labelled batches.",
  },
  {
    title: "Cold Chain",
    text: "Monitors temperature, humidity and location of shipments in transit and flags readings outside the limits.",
  },
  {
    title: "Pharmacy",
    text: "Receives deliveries, bills sales at the counter and recommends reorder quantities from actual demand.",
  },
];

// Public landing page with links to sign in and sign up.
export default function Home() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Brand />
          <nav className="flex items-center gap-1">
            <ThemeToggle />
            <Button variant="ghost" nativeButton={false} render={<Link href="/login" />}>
              Sign in
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-4 py-16 sm:px-6 sm:py-24">
        <section className="max-w-2xl space-y-5">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            One view of the medicine supply chain, from early demand signals to the pharmacy shelf.
          </h1>
          <p className="text-base text-muted-foreground">
            PharmaTwin is a digital twin of a Sri Lankan pharmaceutical supply chain. Staff sign in
            to the module for their role; drivers use the driver portal.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="lg" className="px-4" nativeButton={false} render={<Link href="/login" />}>
              Sign in
            </Button>
            <Button size="lg" variant="outline" className="px-4" nativeButton={false} render={<Link href="/signup" />}>
              Create an account
            </Button>
          </div>
        </section>

        <section aria-labelledby="modules-heading" className="space-y-4">
          <h2 id="modules-heading" className="text-sm font-semibold text-muted-foreground">
            Modules
          </h2>
          <ol className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
            {MODULES.map((module, index) => (
              <li key={module.title} className="space-y-1.5 bg-card p-5">
                <p className="font-mono text-xs text-muted-foreground">0{index + 1}</p>
                <h3 className="font-medium">{module.title}</h3>
                <p className="text-sm text-muted-foreground">{module.text}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-sm text-muted-foreground sm:px-6">
          <span>© {new Date().getFullYear()} PharmaTwin</span>
          <Link href="/driver/login" className="underline-offset-4 hover:text-foreground hover:underline">
            Driver portal
          </Link>
        </div>
      </footer>
    </div>
  );
}
