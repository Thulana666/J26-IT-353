"use client";

import { useEffect, useState, useTransition } from "react";
import { ChevronDownIcon, FlaskConicalIcon } from "lucide-react";
import { getObserved } from "@/app/dashboard/medicine-impact/demand/actions";
import { EmptyState } from "@/components/app/states";
import { ForecastChart } from "@/components/dashboard/forecast-chart";
import { ChangeBadge } from "@/components/dashboard/status-badges";
import { NewsLink } from "@/components/event-intel/news-link";
import { focusRing, plural } from "@/components/event-intel/shared";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PROVENANCE_LABELS } from "@/lib/forecasts";
import { FORECAST_HORIZONS, stockCover } from "@/lib/forecast-view";
import { cn } from "@/lib/utils";

const SCOPE = { district: "in the district", province: "in the province", national: "national report" };
const MODEL_LABELS = {
  seasonal_naive: "Same weekday last week",
  moving_average_28: "28-day average",
  holt_winters: "Holt-Winters (weekly)",
  A_history: "Sales history only (shown as \"past sales\")",
  B1_events_noprior: "History + event features",
  B2_events_full: "History + events + medicine list (shown as \"with events\")",
};
const SCENARIO_LABELS = {
  S1_strong: "Strong effect",
  S2_moderate_delayed: "Moderate effect, 7-day delay",
  S3_weak: "Weak effect",
  S4_local_strong: "Strong effect, local events only",
};

const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const n = (v) => (v === null || v === undefined ? "–" : fmt.format(Math.round(v)));
const pct = (v) => (v === null || v === undefined ? null : Math.round(v * 100));
const date = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");
const shortDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
// "10 Oct – 23 Oct 2026": the forecast days a total covers.
const rangeOf = (days, horizon) => {
  const shown = days.filter((d) => d.horizonDay <= horizon);
  return shown.length ? `${shortDate(shown[0].date)} – ${date(shown.at(-1).date)}` : "–";
};
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const mae = (m) => (m ? `${m.mean.toFixed(2)}${m.sd ? ` ± ${m.sd.toFixed(2)}` : ""}` : "–");

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function toDays(start, series) {
  return series ? series.qty.map((qty, i) => ({ date: addDays(start, i), qty, stockout: series.stockout[i] })) : [];
}

// Forecasts per pharmacy and medicine, for pharmacies (their own) and the admin.
// Warehouses see totals across pharmacies instead (DemandSummary).
// initialSeries: the medicine to chart first, e.g. chosen on the Events page.
export function ForecastDetails({ data, observed, initialSeries = null }) {
  const { run, groups, view } = data;
  const [horizon, setHorizon] = useState(14);
  const [seriesKey, onSeries] = useState(initialSeries);
  // Opened from the Events page: bring the chosen forecast into view. The
  // section streams in after navigation, so the #forecast-details hash alone
  // does not scroll.
  useEffect(() => {
    if (!initialSeries) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("forecast-details")?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  }, [initialSeries]);

  const header = (
    <div className="flex flex-wrap items-center gap-2">
      <h2 id="forecast-title" className="font-semibold">{view === "pharmacy" ? "Your demand forecast" : "Forecasts by pharmacy"}</h2>
      {run && run.data_provenance !== "pos" && (
        <Badge variant="outline" className="border-warning/40 text-warning">
          <FlaskConicalIcon aria-hidden="true" />
          Experimental
        </Badge>
      )}
    </div>
  );

  if (!run || groups.length === 0) {
    return (
      <section id="forecast-details" aria-labelledby="forecast-title" className="scroll-mt-20 space-y-3">
        {header}
        <EmptyState title={run ? "No forecast for your pharmacy" : "No forecast has been made yet"}>
          {view === "pharmacy"
            ? "A forecast needs at least 8 weeks of recorded sales at a pharmacy with a known district."
            : "Generate one with the button at the top of the page."}
        </EmptyState>
      </section>
    );
  }

  const first = groups[0].days[0]?.date;
  const last = groups[0].days.at(-1)?.date;
  const passed = last && last < data.today;
  const started = first && first <= data.today;
  const range = rangeOf(groups[0].days, horizon);
  const sorted = [...groups].sort((a, b) => (b.totals[horizon].change ?? 0) - (a.totals[horizon].change ?? 0));
  const selected = groups.find((g) => g.key === seriesKey) ?? sorted[0];
  const preloaded = observed?.ok ? observed : null;
  const soldOf = (g) => {
    const s = preloaded?.series.find((x) => x.pharmacy_id === g.pharmacyId && x.medicine_id === g.medicineId);
    return s ? s.qty.slice(-28).reduce((a, b) => a + b, 0) : null;
  };

  return (
    <section id="forecast-details" aria-labelledby="forecast-title" className="scroll-mt-20 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          {header}
          <p className="max-w-3xl text-sm text-muted-foreground">
            {run.data_provenance === "pos"
              ? "Made from recorded pharmacy sales. "
              : "Made from generated demo sales of the SAMPLE pharmacies, to show how forecasting works. Not real demand. "}
            Covers {date(first)} to {date(last)}, from sales up to {date(run.history_end)}.
          </p>
          {passed && (
            <p className="max-w-3xl text-sm text-warning">
              Out of date: this period ended {plural(daysBetween(last, data.today), "day")} ago. The newest sales in the system end on {date(run.history_end)},
              so a new forecast would cover the same days. An up-to-date forecast needs sales recorded up to today.
            </p>
          )}
          {!passed && started && <p className="text-sm text-muted-foreground">This period has started; the first days are already past.</p>}
        </div>
        <HorizonSwitch value={horizon} onChange={setHorizon} />
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Medicine</TableHead>
            {view === "pharmacy" && <TableHead className="text-right">Sold, last 28 days</TableHead>}
            <TableHead className="text-right">Expected, past sales</TableHead>
            <TableHead className="text-right">Expected, with events</TableHead>
            <TableHead className="text-right">Likely range</TableHead>
            <TableHead className="text-right">Difference</TableHead>
            {view === "pharmacy" && <TableHead className="text-right">Stock</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted.map((g) => {
            const t = g.totals[horizon];
            const available = data.stock[g.medicineId];
            const cover = stockCover(available, t.normal, horizon);
            const active = g.key === selected.key;
            return (
              <TableRow key={g.key} data-state={active ? "selected" : undefined}>
                <TableCell>
                  <button type="button" onClick={() => onSeries(g.key)} aria-pressed={active} className={cn("rounded-sm text-left", focusRing)}>
                    <span className="block font-medium underline-offset-4 hover:underline">{g.medicine}</span>
                    <span className="block text-xs text-muted-foreground">
                      {view === "admin" ? `${g.pharmacy} · ${g.district ?? "district not set"}` : (g.category ?? "No category")} · per {g.unit}
                    </span>
                  </button>
                </TableCell>
                {view === "pharmacy" && <TableCell className="text-right tabular-nums">{n(soldOf(g))}</TableCell>}
                <TableCell className="text-right tabular-nums text-muted-foreground">{n(t.normal)}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{n(t.eventAware)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{n(t.lower)} – {n(t.upper)}</TableCell>
                <TableCell className="text-right">{t.change === null ? "–" : <ChangeBadge value={pct(t.change)} />}</TableCell>
                {view === "pharmacy" && (
                  <TableCell className="text-right tabular-nums">
                    {available === undefined ? (
                      <span className="text-muted-foreground">No record</span>
                    ) : (
                      <>
                        <span className="block">{n(available)}</span>
                        {cover !== null && (
                          <span className={cn("block text-xs", cover < horizon ? "text-warning" : "text-muted-foreground")}>
                            about {plural(cover, "day")}
                          </span>
                        )}
                      </>
                    )}
                  </TableCell>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        Totals for the first {horizon} forecast days ({range}), in each medicine&apos;s dispensing unit.
        {view === "pharmacy" && " Stock is what is on hand now, less reserved units; days are at the past-sales rate."}
      </p>

      <SeriesChart key={selected.key} group={selected} data={data} preloaded={preloaded} horizon={horizon} range={range} />

      <ModelNotes data={data} />
    </section>
  );
}

export function HorizonSwitch({ value, onChange }) {
  return (
    <div role="group" aria-label="Forecast horizon" className="flex rounded-md border p-0.5">
      {FORECAST_HORIZONS.map((days) => (
        <button
          key={days}
          type="button"
          aria-pressed={value === days}
          onClick={() => onChange(days)}
          className={cn(
            "rounded px-2.5 py-1 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
            focusRing,
            value === days && "bg-muted font-medium text-foreground"
          )}
        >
          {days} days
        </button>
      ))}
    </div>
  );
}

// One medicine: past sales, both forecasts and the events behind the difference.
function SeriesChart({ group, data, preloaded, horizon, range }) {
  const fromPreload = preloaded?.series.find((s) => s.pharmacy_id === group.pharmacyId && s.medicine_id === group.medicineId);
  const [loaded, setLoaded] = useState(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (preloaded || data.view !== "admin") return;
    startTransition(async () => {
      setLoaded(await getObserved({ runId: data.run.id, pharmacyId: group.pharmacyId, medicineId: group.medicineId }));
    });
  }, [preloaded, data.view, data.run.id, group.pharmacyId, group.medicineId]);

  const start = fromPreload ? preloaded.start : loaded?.ok ? loaded.start : null;
  const series = fromPreload ?? (loaded?.ok ? loaded.series[0] : null);
  const t = group.totals[horizon];
  const linked = group.mappedEvents;

  return (
    <div className="grid gap-x-8 gap-y-4 rounded-lg border p-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
      <div className="min-w-0">
        <p className="font-medium">{group.medicine}{data.view === "admin" ? ` · ${group.pharmacy}` : ""}</p>
        <p className="text-sm text-muted-foreground">Quantity per day, counted per {group.unit}: sales up to {date(data.run.history_end)}, then the forecast for {range}.</p>
        <div className="mt-3">
          <ForecastChart observed={start ? toDays(start, series) : []} days={group.days.filter((d) => d.horizonDay <= horizon)} unit={group.unit} />
        </div>
        {pending && <p className="text-xs text-muted-foreground">Loading past sales…</p>}
        {loaded && !loaded.ok && <p className="text-xs text-destructive">Past sales could not be loaded: {loaded.error}</p>}
      </div>
      <div className="space-y-3 text-sm">
        <p>
          {range}: <span className="font-medium">{n(t.eventAware)}</span> expected with events, against{" "}
          {n(t.normal)} from past sales alone (counted per {group.unit}).
        </p>
        <div>
          <p className="text-muted-foreground">Why it may change</p>
          {linked.length === 0 ? (
            <p className="mt-0.5">
              {group.events.length === 0
                ? "No event covered this pharmacy when the forecast was made, so both rely on sales history."
                : "Events covered this pharmacy, but none is linked to this medicine. Any difference comes from the model, not from a linked event."}
            </p>
          ) : (
            <ul className="mt-1 space-y-1.5">
              {linked.slice(0, 5).map((e) => {
                const news = data.eventLinks[e.id];
                return (
                  <li key={e.id} className="flex items-baseline justify-between gap-3">
                    <span>
                      {e.title} <span className="text-muted-foreground">{SCOPE[e.scope] ?? e.scope}</span>
                    </span>
                    {news && <NewsLink report={news} />}
                  </li>
                );
              })}
              {linked.length > 5 && <li className="text-muted-foreground">and {linked.length - 5} more</li>}
            </ul>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Events count only if they were reported before the forecast started. A link to this medicine comes from the reference list; it does not show that the event raised sales.
        </p>
      </div>
    </div>
  );
}

function ModelNotes({ data }) {
  const { run, view } = data;
  const results = run.evaluation?.results ?? [];
  const simulations = run.evaluation?.simulations ?? [];
  return (
    <Collapsible>
      <CollapsibleTrigger className={cn("group flex items-center gap-1 rounded-sm text-sm font-medium", focusRing)}>
        How these forecasts are made
        <ChevronDownIcon aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-5 pt-3 text-sm">
        <ul className="max-w-3xl list-disc space-y-1 pl-5 text-muted-foreground">
          <li>&ldquo;Past sales&rdquo; uses sales history only. &ldquo;With events&rdquo; also uses events reported before the forecast started.</li>
          <li>The likely range is where 8 of 10 past days fell around the forecast. It is not a guarantee.</li>
          <li>Days when the medicine was out of stock are treated as unknown demand, not as zero.</li>
          <li>On the demo data, adding events has not made forecasts more accurate than sales history alone.</li>
          <li>Event severity is not used: the news analysis does not rate it.</li>
        </ul>
        {view === "admin" && (
          <>
            <p className="text-muted-foreground">
              Model {run.model_version} · {PROVENANCE_LABELS[run.data_provenance] ?? run.data_provenance} · {plural(run.series_count ?? 0, "series", "series")}
            </p>
            {results.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-medium">Test error on the original demo data (MAE, units per day; mean ± sd over 3 seeds)</h3>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Model</TableHead>
                      {results.map((r) => <TableHead key={r.horizon} className="text-right">{r.horizon} days ahead</TableHead>)}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.keys(MODEL_LABELS).map((m) => (
                      <TableRow key={m}>
                        <TableCell>{MODEL_LABELS[m]}</TableCell>
                        {results.map((r) => <TableCell key={r.horizon} className="text-right tabular-nums">{mae(r.test?.[m])}</TableCell>)}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            {simulations.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-medium">Controlled simulation: recovery of known, injected event effects</h3>
                <p className="text-muted-foreground">Tests the method on copies of the demo sales. It says nothing about how real demand responds.</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Scenario</TableHead>
                      <TableHead className="text-right">Horizon</TableHead>
                      <TableHead className="text-right">MAE in event periods, past sales</TableHead>
                      <TableHead className="text-right">With events</TableHead>
                      <TableHead className="text-right">Injected increase recovered</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {simulations.map((r) => (
                      <TableRow key={`${r.scenario}-${r.horizon}`}>
                        <TableCell>{SCENARIO_LABELS[r.scenario] ?? r.scenario}</TableCell>
                        <TableCell className="text-right">{r.horizon} d</TableCell>
                        <TableCell className="text-right tabular-nums">{mae(r.event_window?.A_history)}</TableCell>
                        <TableCell className="text-right tabular-nums">{mae(r.event_window?.B2_events_full)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {r.recovery?.B2_events_full ? `${Math.round(r.recovery.B2_events_full.mean * 100)}%` : "–"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
