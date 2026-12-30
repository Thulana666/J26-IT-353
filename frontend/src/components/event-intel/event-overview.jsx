"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_PERIOD, DISTRICTS, EVENT_LEVELS, LEVELS, PERIODS, buildAreas, buildTopics, describeTopic, eventLevelOf,
} from "@/lib/event-intel";
import { deliveryNote, referenceImpacts, shortName } from "@/lib/event-medicine-map";
import { cn } from "@/lib/utils";
import { AreaList, NewsLink, mergeMedicines, rowId } from "./area-list";
import { DistrictMap } from "./district-map";
import { MedicineList } from "./medicine-list";
import { HeatSwatch, districtStatus, focusRing, plural, signal } from "./shared";
import styles from "./heat.module.css";

const AREA_LIMIT = 8;
const link = "text-foreground underline underline-offset-4 hover:no-underline";

// The whole Event Overview for the loaded reports. Period, event and district
// are chosen here in the browser; nothing is fetched again.
export function EventOverview({ data }) {
  const [days, setDays] = useState(DEFAULT_PERIOD);
  const [topicKey, setTopicKey] = useState(null); // null: all events
  const [district, setDistrict] = useState(null);
  const [hovered, setHovered] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const topics = useMemo(() => buildTopics(data, { days, now: data.now }), [data, days]);
  const topic = topics.find((t) => t.key === topicKey) ?? null;
  const shown = useMemo(() => (topic ? [topic] : topics), [topic, topics]);
  const areas = useMemo(() => buildAreas(shown), [shown]);

  const period = <PeriodPicker days={days} onChange={setDays} />;
  if (topics.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex justify-end">{period}</div>
        <EmptyState title="No events detected in this period">
          No analysed report describes a relevant event in Sri Lanka. Choose a longer period, or check that articles are being collected.
        </EmptyState>
      </div>
    );
  }

  // Stored impacts replace the reference list. Unchanged demand needs no action, so it is left out.
  const impactsOf = (t) => {
    const stored = data.impacts.filter((i) => t.eventIds.includes(i.eventId));
    return (stored.length > 0 ? stored : referenceImpacts(t.subject))
      .filter((i) => i.direction === "increase" || i.direction === "decrease")
      .filter((i, index, all) => all.findIndex((other) => other.category === i.category) === index);
  };

  const areaOf = new Map(areas.map((area) => [area.name, area]));
  const districts = DISTRICTS.map((name) => {
    const entries = areaOf.get(name)?.entries ?? [];
    const single = topic?.districts.find((d) => d.name === name);
    return {
      name,
      level: single ? single.level : eventLevelOf(entries.length),
      events: entries.map(({ topic: { label }, district: d }) => ({
        label,
        status: districtStatus(d),
        // With one event the colour is the number of reports, so the card states it too.
        signal: topic && !d.warningOnly && d.reason.caseShare !== null ? `${plural(d.count, "report")}, ${signal(d)}` : signal(d),
      })),
      medicines: mergeMedicines(entries.map((e) => e.topic), impactsOf)
        .filter((m) => m.direction === "increase")
        .map((m) => shortName(m.category)),
      // Only read when no event affects the district.
      note: single ? `${topic.label}: ${districtStatus(single)}` : "No event reported here",
    };
  });

  // The map opens the district's row, so bring the row into view.
  const selectOnMap = (name) => {
    setDistrict(name);
    if (!name || !areaOf.has(name)) return;
    if (areas.findIndex((area) => area.name === name) >= AREA_LIMIT) setShowAll(true);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => document.getElementById(rowId(name))?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "nearest" }));
  };
  const unplaced = shown.filter((t) => t.affected.length === 0);
  const needsReview = shown.reduce((sum, t) => sum + t.needsReview, 0);
  const total = shown.reduce((sum, t) => sum + t.reports.length, 0);
  const delivery = topic?.affected.length > 0 ? deliveryNote(topic.subject) : null;

  return (
    <div className={cn(styles.heat, "flex flex-col gap-5")}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <EventPicker topics={topics} current={topic} areaCount={buildAreas(topics).length} onChoose={setTopicKey} />
        {period}
      </div>

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        <div className="self-start rounded-lg border bg-(--map-sea) lg:sticky lg:top-18">
          <DistrictMap
            districts={districts}
            selected={district}
            highlighted={hovered}
            onSelect={selectOnMap}
            label={topic ? `Map of districts, coloured by reports on ${topic.label}` : "Map of districts, coloured by number of events"}
          />
          <MapLegend title={topic ? "Reports per district" : "Events per district"} levels={topic ? LEVELS : EVENT_LEVELS} />
        </div>

        <div className="min-w-0 space-y-7">
          <MedicineList topics={shown} impactsOf={impactsOf} />

          <section aria-labelledby="areas-title">
            <h2 id="areas-title" className="font-semibold">Affected districts</h2>
            {topic && <p className="mt-0.5 text-sm text-muted-foreground">{describeTopic(topic)}{delivery && ` ${delivery}`}</p>}
            {areas.length > 0 && (
              <div className="mt-2">
                <AreaList
                  areas={showAll ? areas : areas.slice(0, AREA_LIMIT)}
                  levels={new Map(districts.map((d) => [d.name, d.level]))}
                  impactsOf={impactsOf}
                  selected={district}
                  onSelect={setDistrict}
                  onHover={setHovered}
                />
              </div>
            )}
            {areas.length > AREA_LIMIT && (
              <Button variant="ghost" size="sm" className="mt-2 -ml-2" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? "Show fewer" : `Show all ${areas.length} districts`}
              </Button>
            )}
            {unplaced.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {unplaced.map((t) => (
                  <li key={t.key} className="flex items-baseline justify-between gap-3">
                    <span>{t.label} <span className="text-muted-foreground">area not stated</span></span>
                    <NewsLink report={t.reports[0]} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <p className="max-w-4xl border-t pt-4 text-xs text-muted-foreground">
        Medicines come from{" "}
        {shown.some((t) => data.impacts.some((i) => t.eventIds.includes(i.eventId))) ? "impacts stored for the event or " : ""}
        a fixed list by event type that needs a pharmacist&apos;s review (<Link href="/dashboard/medicine-impact/analysis" className={link}>Medicine impact</Link>).
        They are possible needs, not measured ones: <Link href="/dashboard/medicine-impact/forecasts" className={link}>Event forecasts</Link> are experimental and made from demo sales, so no recorded sales confirm a change yet.
        Areas are read automatically from public reports and are not verified; {needsReview} of {plural(total, "report")} still need a human check.
      </p>
    </div>
  );
}

function EventPicker({ topics, current, areaCount, onChoose }) {
  const options = [
    { key: null, label: "All events", note: plural(areaCount, "district") },
    ...topics.map((t) => ({
      key: t.key,
      label: t.label,
      note: [
        t.affected.length > 0 ? plural(t.affected.length, "district") : "Area not stated",
        t.severity && `${t.severity} severity`,
        t.alertLevel && `${t.alertLevel.toLowerCase()} alert`,
      ].filter(Boolean).join(", "),
    })),
  ];
  return (
    <div role="group" aria-label="Show event" className="flex min-w-0 gap-2 max-sm:-m-1 max-sm:overflow-x-auto max-sm:p-1 sm:flex-wrap">
      {options.map(({ key, label, note }) => {
        const active = key === (current?.key ?? null);
        return (
          <button
            key={key ?? "all"}
            type="button"
            aria-pressed={active}
            onClick={() => onChoose(key)}
            className={cn(
              "shrink-0 rounded-md border px-3 py-1.5 text-left text-muted-foreground transition-colors hover:bg-muted",
              focusRing,
              active && "border-foreground/60 bg-muted"
            )}
          >
            <span className="block text-sm font-medium text-foreground">{label}</span>
            <span className="block text-xs">{note}</span>
          </button>
        );
      })}
    </div>
  );
}

function PeriodPicker({ days, onChange }) {
  return (
    <div role="group" aria-label="Period" className="flex rounded-md border p-0.5">
      {PERIODS.map((p) => (
        <button
          key={p.days}
          type="button"
          aria-pressed={days === p.days}
          onClick={() => onChange(p.days)}
          className={cn(
            "rounded px-2.5 py-1 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
            focusRing,
            days === p.days && "bg-muted font-medium text-foreground"
          )}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

function MapLegend({ title, levels }) {
  return (
    <div className="px-4 pb-3 text-xs">
      <p className="font-medium">{title}</p>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        {levels.map((level) => (
          <li key={level.key} className="flex items-center gap-1.5">
            <HeatSwatch level={level.key} />
            {level.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
