import Link from "next/link";
import { ChevronDownIcon, PillIcon, TruckIcon, WarehouseIcon } from "lucide-react";
import { Brand } from "@/components/brand";
import { Pricing } from "@/components/home/pricing";
import { ProductPreview } from "@/components/home/product-preview";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

export const metadata = {
  title: "PharmaTwin: software for pharmacies and warehouses in Sri Lanka",
  description: "Stock, orders and cold-chain deliveries for pharmacies and the warehouses that supply them.",
};

const NAV = [
  ["Features", "#features"],
  ["How it works", "#how-it-works"],
  ["Pricing", "#pricing"],
  ["FAQ", "#faq"],
];

const FEATURES = [
  {
    icon: PillIcon,
    title: "For pharmacies",
    text: "Everything for the counter and the stock room.",
    points: ["Fast billing: scan or search medicines", "Stock by batch, with expiry alerts", "Check deliveries against your order", "Reorder suggestions from your sales"],
  },
  {
    icon: WarehouseIcon,
    title: "For warehouses",
    text: "Know where every batch is and what to send first.",
    points: ["Stock by zone, rack and shelf", "First-expiry-first-out picking", "QR labels for every batch", "Pharmacy orders and returns in one list"],
  },
  {
    icon: TruckIcon,
    title: "For deliveries",
    text: "Your own drivers, with the cold chain in view.",
    points: ["Assign drivers and trucks to trips", "Live temperature, humidity and location", "Alerts when a limit is crossed", "Drivers confirm delivery in their app"],
  },
];

const STEPS = [
  ["Register", "Sign up as a pharmacy or a warehouse with your business details."],
  ["Get approved", "We check your registration, then your workspace opens."],
  ["Add your team", "Invite staff and drivers and start working."],
];

const FAQ = [
  [
    "Who can use PharmaTwin?",
    "Pharmacies and pharmaceutical warehouses or distributors in Sri Lanka. Each organization registers once and then adds its own staff.",
  ],
  [
    "How do I pay?",
    "After your registration is approved, our team sets up your plan and sends an invoice. There is no card payment on the website.",
  ],
  [
    "Can my staff have their own logins?",
    "Yes. Each person creates an account and your admin adds them on the Staff page, as admin, staff or (in a warehouse) driver.",
  ],
  [
    "Can other organizations see my data?",
    "No. Each pharmacy and warehouse sees only its own records. A pharmacy and its warehouse share only the orders, deliveries and returns between them.",
  ],
  [
    "Do I need special hardware for deliveries?",
    "Only for live temperature tracking: a small sensor in each truck. Drivers use their own phone for the driver app.",
  ],
];

function SectionHeader({ eyebrow, title, text }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold text-primary">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {text && <p className="mt-4 text-lg text-muted-foreground">{text}</p>}
    </div>
  );
}

export default function Home() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-4 sm:px-6">
          <Link href="/" aria-label="PharmaTwin home">
            <Brand />
          </Link>
          <nav aria-label="Main" className="hidden gap-6 text-sm font-medium text-muted-foreground md:flex">
            {NAV.map(([label, href]) => (
              <a key={href} href={href} className="transition-colors hover:text-foreground">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" nativeButton={false} render={<Link href="/login" />}>
              Sign in
            </Button>
            <Button className="hidden px-4 sm:inline-flex" nativeButton={false} render={<Link href="/signup" />}>
              Get started
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="border-b bg-gradient-to-b from-accent/60 to-background">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-2">
            <div>
              <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl lg:text-[3.4rem] lg:leading-[1.1]">
                Manage your pharmacy or warehouse in one place
              </h1>
              <p className="mt-6 max-w-xl text-lg text-muted-foreground">
                Stock, orders and cold-chain deliveries for pharmacies and the warehouses that supply them, built for Sri Lanka.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button size="lg" className="h-11 px-6 text-base" nativeButton={false} render={<Link href="/signup" />}>
                  Get started
                </Button>
                <Button size="lg" variant="outline" className="h-11 px-6 text-base" nativeButton={false} render={<a href="#pricing" />}>
                  View pricing
                </Button>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">Already registered? <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">Sign in</Link></p>
            </div>
            <ProductPreview />
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-16 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionHeader
              eyebrow="Features"
              title="One system from warehouse to counter"
              text="Pharmacies, warehouses and their drivers work on the same orders and deliveries."
            />
            <div className="mt-14 grid gap-6 md:grid-cols-3">
              {FEATURES.map(({ icon: Icon, title, text, points }) => (
                <div key={title} className="rounded-xl border bg-card p-6">
                  <span className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 text-lg font-semibold">{title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{text}</p>
                  <ul className="mt-5 space-y-2.5 text-sm">
                    {points.map((point) => (
                      <li key={point} className="flex gap-2.5">
                        <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                        {point}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-16 border-y bg-muted/40 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionHeader eyebrow="How it works" title="Start in three steps" />
            <ol className="mt-14 grid gap-10 md:grid-cols-3">
              {STEPS.map(([title, text], index) => (
                <li key={title} className="text-center">
                  <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-primary text-base font-semibold text-primary-foreground">
                    {index + 1}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold">{title}</h3>
                  <p className="mx-auto mt-2 max-w-xs text-muted-foreground">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="scroll-mt-16 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionHeader eyebrow="Pricing" title="Simple plans for every size" text="Choose your organization type to see its plans." />
            <div className="mt-12">
              <Pricing />
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-16 border-t bg-muted/40 py-20 sm:py-24">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <SectionHeader eyebrow="FAQ" title="Questions and answers" />
            <div className="mt-12 divide-y rounded-xl border bg-card">
              {FAQ.map(([question, answer]) => (
                <details key={question} className="group px-6 py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                    {question}
                    <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="mt-3 text-muted-foreground">{answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Call to action */}
        <section className="py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="rounded-2xl bg-primary px-6 py-14 text-center text-primary-foreground sm:px-12">
              <h2 className="text-3xl font-semibold tracking-tight">Ready to get started?</h2>
              <p className="mx-auto mt-3 max-w-xl text-primary-foreground/85">
                Register your pharmacy or warehouse today. Your team can start once you are approved.
              </p>
              <Button
                size="lg"
                variant="secondary"
                className="mt-8 h-11 px-6 text-base"
                nativeButton={false}
                render={<Link href="/signup" />}
              >
                Register now
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-[2fr_1fr_1fr] sm:px-6">
          <div className="space-y-3">
            <Brand />
            <p className="max-w-xs text-sm text-muted-foreground">Software for pharmacies and pharmaceutical warehouses in Sri Lanka.</p>
          </div>
          <div className="space-y-3 text-sm">
            <p className="font-semibold">Product</p>
            <ul className="space-y-2 text-muted-foreground">
              {NAV.map(([label, href]) => (
                <li key={href}>
                  <a href={href} className="hover:text-foreground">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-3 text-sm">
            <p className="font-semibold">Account</p>
            <ul className="space-y-2 text-muted-foreground">
              <li>
                <Link href="/login" className="hover:text-foreground">
                  Sign in
                </Link>
              </li>
              <li>
                <Link href="/signup" className="hover:text-foreground">
                  Register
                </Link>
              </li>
              <li>
                <Link href="/driver/login" className="hover:text-foreground">
                  Driver portal
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t">
          <p className="mx-auto max-w-6xl px-4 py-5 text-sm text-muted-foreground sm:px-6">© {new Date().getFullYear()} PharmaTwin</p>
        </div>
      </footer>
    </div>
  );
}
