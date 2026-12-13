import Link from "next/link";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { PLANS, formatPrice } from "@/lib/pricing";

export const metadata = {
  title: "PharmaTwin",
  description: "Stock, orders and deliveries for pharmacies and warehouses in Sri Lanka.",
};

const FEATURES = [
  ["Pharmacies", "Sell at the counter, receive deliveries and know when to reorder."],
  ["Warehouses", "Store stock by expiry, fill pharmacy orders and print QR labels."],
  ["Deliveries", "Send your own drivers and watch the temperature on the way."],
];

// Public home page.
export default function Home() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link href="/" aria-label="PharmaTwin home">
            <Brand />
          </Link>
          <nav className="flex items-center gap-1">
            <Button variant="ghost" className="hidden sm:inline-flex" nativeButton={false} render={<a href="#pricing" />}>
              Pricing
            </Button>
            <ThemeToggle />
            <Button variant="ghost" nativeButton={false} render={<Link href="/login" />}>
              Sign in
            </Button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6">
        <section className="max-w-2xl space-y-6 py-20 sm:py-28">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Run your pharmacy or warehouse in one place.</h1>
          <p className="text-lg text-muted-foreground">Stock, orders and deliveries for pharmacies and warehouses in Sri Lanka.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="lg" className="px-5" nativeButton={false} render={<Link href="/signup" />}>
              Get started
            </Button>
            <Button size="lg" variant="outline" className="px-5" nativeButton={false} render={<a href="#pricing" />}>
              See pricing
            </Button>
          </div>
        </section>

        <section aria-label="What you get" className="grid gap-8 border-t py-14 sm:grid-cols-3">
          {FEATURES.map(([title, text]) => (
            <div key={title} className="space-y-2">
              <h2 className="font-semibold">{title}</h2>
              <p className="text-muted-foreground">{text}</p>
            </div>
          ))}
        </section>

        <section id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-4 space-y-8 border-t py-14">
          <div className="space-y-2">
            <h2 id="pricing-heading" className="text-2xl font-semibold tracking-tight">
              Pricing
            </h2>
            <p className="text-muted-foreground">Monthly, in Sri Lankan rupees.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PLANS.map((plan) => (
              <div key={`${plan.group}-${plan.name}`} className="flex flex-col gap-4 rounded-lg border bg-card p-5">
                <p className="text-sm text-muted-foreground">
                  {plan.group} <span className="font-medium text-foreground">{plan.name}</span>
                </p>
                <p>
                  <span className="text-2xl font-semibold tabular-nums">{formatPrice(plan.price)}</span>
                  <span className="text-sm text-muted-foreground"> / month</span>
                </p>
                <ul className="flex-1 space-y-1.5 text-sm text-muted-foreground">
                  {plan.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                <Button variant="outline" nativeButton={false} render={<Link href="/signup" />}>
                  Get started
                </Button>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground sm:px-6">
          <span>© {new Date().getFullYear()} PharmaTwin</span>
          <Link href="/driver/login" className="underline-offset-4 hover:text-foreground hover:underline">
            Driver portal
          </Link>
        </div>
      </footer>
    </div>
  );
}
