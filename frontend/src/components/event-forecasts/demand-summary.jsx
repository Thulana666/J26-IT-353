"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDownRightIcon, ArrowUpRightIcon, FlaskConicalIcon, MinusIcon } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/app/states";
import { ChangeBadge } from "@/components/dashboard/status-badges";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PROVENANCE_LABELS } from "@/lib/forecasts";
import { cn } from "@/lib/utils";
import { HorizonSwitch } from "./forecast-details";

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const pct = (v) => (v === null || v === undefined ? null : Math.round(v * 100));
const date = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const DIRECTION = {
  up: { label: "Rising", icon: ArrowUpRightIcon, className: "text-warning" },
  down: { label: "Falling", icon: ArrowDownRightIcon, className: "text-info" },
  steady: { label: "About the same", icon: MinusIcon, className: "text-muted-foreground" },
  unknown: { label: "No recent sales", icon: MinusIcon, className: "text-muted-foreground" },
};

// Units sold before the forecast against units expected after it, per medicine,
// added up over all pharmacies. Figures that would be one pharmacy's own are
// withheld by the backend; only the direction is shown for those.
// events: { days, byCategory: { [category]: [event labels] } } from recent news.
export function DemandSummary({ summary, today, title, events = null }) {
  const eventsOf = (m) => events?.byCategory[m.category] ?? [];
  const [horizon, setHorizon] = useState(14);

  if (!summary) return null;
  if (!summary.ok) return <ErrorState title="Demand across pharmacies could not be loaded" message={summary.error} />;
  const { run, medicines, minPharmacies } = summary;
  if (medicines.length === 0) {
    return (
      <EmptyState title="No forecast yet">
        Totals appear once pharmacies with a known district have 8 weeks of sales and a forecast has been generated.
      </EmptyState>
    );
  }

  const end = run.history_end;
  const firstDay = addDays(end, 1);
  const lastDay = addDays(end, horizon);
  const passed = addDays(end, run.horizon_days ?? 30) < today;
  const demo = run.data_provenance !== "pos";

  return (
    <section aria-labelledby="summary-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="summary-title" className="font-semibold">{title}</h2>
            {demo && (
              <Badge variant="outline" className="border-warning/40 text-warning">
                <FlaskConicalIcon aria-hidden="true" />
                Experimental
              </Badge>
            )}
          </div>
          <p className="max-w-3xl text-sm text-muted-foreground">
            {demo ? `${PROVENANCE_LABELS[run.data_provenance] ?? "Demo data"}: generated sales of the SAMPLE pharmacies, not real demand. ` : ""}
            Units sold in the {horizon} days up to {date(end)}, against units expected from {date(firstDay)} to {date(lastDay)}.
          </p>
          {passed && (
            <p className="max-w-3xl text-sm text-warning">
              Out of date: the newest sales in the system end on {date(end)}. An up-to-date view needs sales recorded up to today.
            </p>
          )}
        </div>
        <HorizonSwitch value={horizon} onChange={setHorizon} />
      </div>

      {/* Phones: one block per medicine, so the change and districts stay in view. */}
      <ol className="divide-y border-y sm:hidden">
        {medicines.map((m) => {
          const t = m.horizons[horizon];
          return (
            <li key={m.medicineId} className="space-y-1 py-3 text-sm">
              <p className="font-medium">{m.name}</p>
              {m.shareable ? (
                <p className="flex flex-wrap items-center gap-x-2 tabular-nums">
                  <span className="text-muted-foreground">{fmt.format(t.sold)} sold</span>
                  <span className="font-medium">{fmt.format(t.expected)} expected</span>
                  {t.change !== null && <ChangeBadge value={pct(t.change)} />}
                </p>
              ) : (
                <p className="text-muted-foreground">
                  <Direction value={t.direction} /> <span className="text-xs">(one pharmacy, figures withheld)</span>
                </p>
              )}
              <Districts districts={m.districts} horizon={horizon} />
              <InTheNews labels={eventsOf(m)} />
              <p className="text-xs text-muted-foreground">
                {[m.category, `per ${m.unit}`, `${m.pharmacies} ${m.pharmacies === 1 ? "pharmacy" : "pharmacies"}`].filter(Boolean).join(" · ")}
              </p>
            </li>
          );
        })}
      </ol>
      <Table className="hidden sm:table">
        <TableHeader>
          <TableRow>
            <TableHead>Medicine</TableHead>
            <TableHead className="text-right">Sold, last {horizon} days</TableHead>
            <TableHead className="text-right">Expected, next {horizon} days</TableHead>
            <TableHead className="text-right">Change</TableHead>
            <TableHead>Where</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {medicines.map((m) => {
            const t = m.horizons[horizon];
            return (
              <TableRow key={m.medicineId} className="align-top">
                <TableCell className="whitespace-normal">
                  <span className="block font-medium">{m.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {[m.category, `per ${m.unit}`, `${m.pharmacies} ${m.pharmacies === 1 ? "pharmacy" : "pharmacies"}`].filter(Boolean).join(" · ")}
                  </span>
                </TableCell>
                {m.shareable ? (
                  <>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{fmt.format(t.sold)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{fmt.format(t.expected)}</TableCell>
                    <TableCell className="text-right">{t.change === null ? "–" : <ChangeBadge value={pct(t.change)} />}</TableCell>
                  </>
                ) : (
                  <TableCell colSpan={3} className="text-right text-muted-foreground">
                    <Direction value={t.direction} /> <span className="text-xs">(one pharmacy, figures withheld)</span>
                  </TableCell>
                )}
                <TableCell className="min-w-48 whitespace-normal">
                  <Districts districts={m.districts} horizon={horizon} />
                  <InTheNews labels={eventsOf(m)} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        In each medicine&apos;s dispensing unit, added up over all pharmacies. A district&apos;s figure is shown only where at least{" "}
        {minPharmacies} pharmacies sell the medicine; elsewhere only whether it is rising or falling. Changes under 5% count as about
        the same. Out-of-stock days lower past sales, so part of a rise can be stock catching up.
        {events && (
          <>
            {" "}
            &ldquo;In the news&rdquo; names events of the last {events.days} days that a reference list links to the medicine; it does
            not show that they changed sales.
          </>
        )}
      </p>
    </section>
  );
}

// Events of the period linked to the medicine's category, with a way to see them.
function InTheNews({ labels }) {
  if (labels.length === 0) return null;
  return (
    <p className="text-xs text-muted-foreground">
      In the news: {labels.join(", ")}{" "}
      <Link href="/dashboard/medicine-impact" className="underline underline-offset-4 hover:text-foreground">
        See where
      </Link>
    </p>
  );
}

function Direction({ value }) {
  const d = DIRECTION[value] ?? DIRECTION.unknown;
  const Icon = d.icon;
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm", d.className)}>
      <Icon aria-hidden="true" className="size-3.5" />
      {d.label}
    </span>
  );
}

// Rising districts first; steady ones are not listed.
function Districts({ districts, horizon }) {
  const rising = districts.filter((d) => d.horizons[horizon].direction === "up");
  const falling = districts.filter((d) => d.horizons[horizon].direction === "down");
  if (rising.length === 0 && falling.length === 0) return <span className="text-sm text-muted-foreground">About the same everywhere</span>;
  const label = (d) => {
    const change = pct(d.horizons[horizon].change);
    return d.shareable && change !== null ? `${d.name} ${change > 0 ? "+" : ""}${change}%` : d.name;
  };
  return (
    <div className="space-y-0.5 text-sm">
      {rising.length > 0 && (
        <p>
          <span className="text-warning">Rising in </span>
          {rising.map(label).join(", ")}
        </p>
      )}
      {falling.length > 0 && (
        <p className="text-muted-foreground">Falling in {falling.map(label).join(", ")}</p>
      )}
    </div>
  );
}
