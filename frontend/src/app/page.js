import Link from "next/link";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { PLANS, formatPrice } from "@/lib/pricing";

export const metadata = {
  title: "PharmaTwin: stock, deliveries and demand for pharmacies and warehouses",
  description:
    "PharmaTwin links Sri Lankan pharmacies and the warehouses that supply them: batch-level stock, first-expiry-first-out picking, cold-chain deliveries and demand forecasts.",
};

// An example record of one batch, start to finish. Illustrative: the
// steps are what PharmaTwin records, the values are made up for the example.
const BATCH_TRAIL = [
  { time: "02 Dec 09:14", where: "Colombo warehouse", what: "Received. Stored on rack B-03, shelf 2. QR label printed." },
  { time: "05 Dec 10:40", where: "Colombo warehouse", what: "Picked first for order PO-0192: earliest expiry in stock." },
  { time: "05 Dec 11:05", where: "Truck WP LB-4471", what: "Dispatched with a sensor. Limits 2 to 8 °C." },
  { time: "05 Dec 13:30", where: "Kadawatha", what: "5.1 °C, 61% humidity. On time." },
  { time: "05 Dec 15:12", where: "Kandy pharmacy", what: "Received. Counted against the order: no discrepancies." },
  { time: "11 Dec 17:48", where: "Kandy pharmacy", what: "Stock below reorder point. Order of 24 suggested." },
];

const PHARMACY_POINTS = [
  ["At the counter", "Scan or search a medicine, bill it, and stock is updated. The batch that expires first is suggested."],
  ["When a delivery arrives", "Check it against the order. Report missing, damaged or wrong items to the warehouse in the same screen."],
  ["Before you run out", "Reorder recommendations come from your own sales and lead times, with a demand forecast for each medicine."],
];

const WAREHOUSE_POINTS = [
  ["In storage", "Every batch has a location down to the shelf and a QR label. Near-expiry stock shows up before it becomes a write-off."],
  ["Filling orders", "Pharmacy orders arrive in one list. Picking follows first expiry, first out, and the pick list says where to go."],
  ["On the road", "Your drivers and trucks carry sensors. You see temperature, humidity and location during the trip, and alerts when a limit is crossed."],
];

const JOIN_STEPS = [
  ["Register", "Choose pharmacy or warehouse and enter your business details and licence or registration number."],
  ["Approval", "The PharmaTwin team checks the registration. You can sign in to your workspace once it is approved."],
  ["Add your team", "Staff create their own accounts. You add them on the Members page, as staff, managers or drivers."],
];

function SectionHeading({ id, title, children }) {
  return (
    <div className="max-w-2xl space-y-2">
      <h2 id={id} className="text-2xl font-semibold tracking-tight">
        {title}
      </h2>
      {children && <p className="text-muted-foreground">{children}</p>}
    </div>
  );
}

function BatchRecord() {
  return (
    <figure className="overflow-hidden rounded-lg border bg-card text-card-foreground shadow-xs">
      <div className="flex items-start justify-between gap-4 border-b bg-muted/50 px-4 py-3">
        <div className="space-y-0.5">
          <p className="font-mono text-xs text-muted-foreground">BATCH INS-2407</p>
          <p className="font-medium">Insulin (soluble) 100 IU/mL</p>
        </div>
        <div className="text-right font-mono text-xs text-muted-foreground">
          <p>Store 2 to 8 °C</p>
          <p>Expires 30 Jun 2027</p>
        </div>
      </div>
      <ol className="divide-y">
        {BATCH_TRAIL.map((step) => (
          <li key={step.time} className="grid grid-cols-[6.5rem_1fr] gap-3 px-4 py-2.5 text-sm">
            <span className="font-mono text-xs leading-5 text-muted-foreground">{step.time}</span>
            <span>
              <span className="font-medium">{step.where}.</span> <span className="text-muted-foreground">{step.what}</span>
            </span>
          </li>
        ))}
      </ol>
      <figcaption className="border-t px-4 py-2 text-xs text-muted-foreground">
        Example record. Each batch keeps a trail like this from the warehouse rack to the pharmacy counter.
      </figcaption>
    </figure>
  );
}

function AudienceSection({ id, title, intro, points, cta }) {
  return (
    <section aria-labelledby={id} className="grid gap-8 border-t py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      <div className="space-y-3">
        <h2 id={id} className="scroll-mt-20 text-2xl font-semibold tracking-tight">
          {title}
        </h2>
        <p className="text-muted-foreground">{intro}</p>
        {cta}
      </div>
      <dl className="grid gap-6 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
        {points.map(([term, text]) => (
          <div key={term} className="space-y-1.5 border-l-2 border-primary/40 pl-4">
            <dt className="font-medium">{term}</dt>
            <dd className="text-sm text-muted-foreground">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function PlanGroup({ id, group }) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h3 id={id} className="text-lg font-semibold">
          {group.title}
        </h3>
        <p className="text-sm text-muted-foreground">{group.intro}</p>
      </div>
      <div className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2" aria-labelledby={id}>
        {group.plans.map((plan) => (
          <article key={plan.name} className="flex flex-col gap-4 bg-card p-5">
            <div className="space-y-1">
              <h4 className="font-medium">{plan.name}</h4>
              <p className="text-sm text-muted-foreground">{plan.summary}</p>
            </div>
            <p>
              <span className="text-2xl font-semibold tabular-nums">{formatPrice(plan.price)}</span>
              <span className="text-sm text-muted-foreground"> / month</span>
            </p>
            <ul className="flex-1 space-y-2 text-sm">
              {plan.features.map((feature) => (
                <li key={feature} className="flex gap-2">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                  {feature}
                </li>
              ))}
            </ul>
            {plan.extra && <p className="text-xs text-muted-foreground">{plan.extra}</p>}
          </article>
        ))}
      </div>
    </div>
  );
}

// Public home page: what PharmaTwin does for pharmacies and warehouses, plans
// and prices, and how to join.
export default function Home() {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="sticky top-0 z-10 border-b bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <Link href="/" aria-label="PharmaTwin home">
            <Brand />
          </Link>
          <nav aria-label="Sections" className="hidden items-center gap-5 text-sm text-muted-foreground md:flex">
            <a href="#pharmacies" className="hover:text-foreground">
              Pharmacies
            </a>
            <a href="#warehouses" className="hover:text-foreground">
              Warehouses
            </a>
            <a href="#demand" className="hover:text-foreground">
              Demand signals
            </a>
            <a href="#pricing" className="hover:text-foreground">
              Pricing
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Button variant="ghost" nativeButton={false} render={<Link href="/login" />}>
              Sign in
            </Button>
            <Button className="hidden px-3 sm:inline-flex" nativeButton={false} render={<Link href="/signup" />}>
              Register
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        <section aria-labelledby="hero-heading" className="grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="space-y-6">
            <h1 id="hero-heading" className="text-3xl font-semibold tracking-tight text-balance sm:text-[2.6rem] sm:leading-[1.15]">
              Stock, deliveries and demand for Sri Lankan pharmacies and the warehouses that supply them.
            </h1>
            <p className="max-w-xl text-lg text-muted-foreground">
              PharmaTwin tracks every batch by expiry, from the warehouse rack to the pharmacy counter, watches cold-chain deliveries
              while they are on the road, and warns you about demand before it reaches your shelf.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <Button size="lg" className="px-4" nativeButton={false} render={<Link href="/signup" />}>
                Register your pharmacy or warehouse
              </Button>
              <Link href="#pricing" className="text-sm font-medium underline-offset-4 hover:underline">
                See plans and prices
              </Link>
            </div>
          </div>
          <BatchRecord />
        </section>

        <AudienceSection
          id="pharmacies"
          title="For pharmacies"
          intro="One place for the counter, the stock room and orders to your warehouse."
          points={PHARMACY_POINTS}
        />

        <AudienceSection
          id="warehouses"
          title="For warehouses"
          intro="Storage by location and expiry, order fulfilment, and deliveries run by your own drivers."
          points={WAREHOUSE_POINTS}
        />

        <section aria-labelledby="demand" className="grid gap-8 border-t py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <div className="space-y-3">
            <h2 id="demand" className="scroll-mt-20 text-2xl font-semibold tracking-tight">
              Demand signals
            </h2>
            <p className="text-muted-foreground">Early warning from outside the pharmacy.</p>
          </div>
          <div className="space-y-4 text-muted-foreground">
            <p>
              PharmaTwin reads Sri Lankan and international health news and alerts every day. When it finds an event that can change
              medicine demand, such as a dengue outbreak in a district or floods that raise the risk of water-borne disease, it
              records the disease, the places and the severity, and links the event to the medicine categories it is likely to
              affect.
            </p>
            <p>
              Those events feed the demand forecasts alongside your own sales. A forecast is an estimate, and it is shown as one:
              with the period it covers, and next to the history it came from.
            </p>
          </div>
        </section>

        <section id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-16 space-y-10 border-t py-14">
          <SectionHeading id="pricing-heading" title="Plans and prices">
            Monthly prices in Sri Lankan rupees, before taxes. After your registration is approved, the PharmaTwin team sets up your
            plan with you. There is no online payment.
          </SectionHeading>
          <div className="grid gap-10 lg:grid-cols-2">
            <PlanGroup id="pricing-pharmacy" group={PLANS.pharmacy} />
            <PlanGroup id="pricing-warehouse" group={PLANS.warehouse} />
          </div>
        </section>

        <section aria-labelledby="join-heading" className="space-y-8 border-t py-14">
          <SectionHeading id="join-heading" title="How joining works" />
          <ol className="grid gap-6 sm:grid-cols-3">
            {JOIN_STEPS.map(([title, text], index) => (
              <li key={title} className="space-y-1.5">
                <p className="font-mono text-sm text-primary">{index + 1}</p>
                <h3 className="font-medium">{title}</h3>
                <p className="text-sm text-muted-foreground">{text}</p>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Button size="lg" className="px-4" nativeButton={false} render={<Link href="/signup" />}>
              Register your pharmacy or warehouse
            </Button>
            <span className="text-sm text-muted-foreground">
              Joining a team that is already registered?{" "}
              <Link href="/signup" className="font-medium text-foreground underline-offset-4 hover:underline">
                Create a staff account
              </Link>
              .
            </span>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground sm:px-6">
          <span>© {new Date().getFullYear()} PharmaTwin</span>
          <nav aria-label="Footer" className="flex gap-4">
            <Link href="/login" className="underline-offset-4 hover:text-foreground hover:underline">
              Sign in
            </Link>
            <Link href="/driver/login" className="underline-offset-4 hover:text-foreground hover:underline">
              Driver portal
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
