"use client";

import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PLAN_GROUPS, YEARLY_MONTHS, formatPrice } from "@/lib/pricing";
import { cn } from "@/lib/utils";

// Two-option switch (pharmacy / warehouse, monthly / yearly).
function Segmented({ label, options, value, onChange }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border bg-muted p-1">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          onClick={() => onChange(key)}
          className={cn(
            "rounded-md px-4 py-1.5 text-sm font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
            value === key ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function PlanCard({ plan, billing }) {
  const custom = plan.monthly == null;
  const amount = custom ? null : billing === "yearly" ? plan.monthly * YEARLY_MONTHS : plan.monthly;

  return (
    <div
      className={cn(
        "relative flex flex-col rounded-xl border bg-card p-6",
        plan.recommended && "border-primary shadow-md ring-1 ring-primary"
      )}
    >
      {plan.recommended && (
        <span className="absolute -top-3 left-6 rounded-full bg-primary px-3 py-0.5 text-xs font-medium text-primary-foreground">
          Recommended
        </span>
      )}
      <h3 className="text-lg font-semibold">{plan.name}</h3>
      <p className="mt-1 min-h-10 text-sm text-muted-foreground">{plan.description}</p>

      <div className="mt-6 min-h-16">
        {custom ? (
          <>
            <p className="text-3xl font-semibold">Custom</p>
            <p className="mt-1 text-sm text-muted-foreground">Priced for your branches</p>
          </>
        ) : (
          <>
            <p>
              <span className="text-3xl font-semibold tabular-nums">{formatPrice(amount)}</span>
              <span className="text-sm text-muted-foreground"> / {billing === "yearly" ? "year" : "month"}</span>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {billing === "yearly"
                ? `${formatPrice(Math.round(amount / 12))} a month, billed yearly`
                : "Billed monthly"}
            </p>
          </>
        )}
      </div>

      <Button
        className="mt-6 w-full"
        size="lg"
        variant={plan.recommended ? "default" : "outline"}
        nativeButton={false}
        render={<Link href="/signup" />}
      >
        {custom ? "Contact us" : "Get started"}
      </Button>

      <ul className="mt-6 space-y-3 border-t pt-6 text-sm">
        {plan.features.map((feature) => (
          <li key={feature} className="flex gap-2.5">
            <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            {feature}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Pricing() {
  const [group, setGroup] = useState("pharmacy");
  const [billing, setBilling] = useState("monthly");

  return (
    <div className="space-y-10">
      <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center sm:gap-4">
        <Segmented
          label="Organization type"
          options={Object.entries(PLAN_GROUPS).map(([key, g]) => [key, g.label])}
          value={group}
          onChange={setGroup}
        />
        <Segmented
          label="Billing"
          options={[
            ["monthly", "Monthly"],
            ["yearly", `Yearly (${12 - YEARLY_MONTHS} months free)`],
          ]}
          value={billing}
          onChange={setBilling}
        />
      </div>
      <div className="grid gap-6 pt-3 md:grid-cols-3">
        {PLAN_GROUPS[group].plans.map((plan) => (
          <PlanCard key={`${group}-${plan.name}`} plan={plan} billing={billing} />
        ))}
      </div>
      <p className="text-center text-sm text-muted-foreground">
        Prices in Sri Lankan rupees. Your plan starts after your registration is approved.
      </p>
    </div>
  );
}
