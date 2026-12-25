"use client";

import { ChevronDownIcon, ExternalLinkIcon, TrendingUpIcon } from "lucide-react";
import { shortName } from "@/lib/event-medicine-map";
import { cn } from "@/lib/utils";
import { HeatSwatch, day, focusRing, isWebAddress, plural, shortSource, signal } from "./shared";

const EARLIER_LIMIT = 3;

export const rowId = (name) => `area-${name.toLowerCase().replaceAll(" ", "-")}`;

// Every medicine once, with the events behind it. Medicines that several events
// call for come first.
export function mergeMedicines(topics, impactsOf) {
  const medicines = new Map();
  for (const topic of topics) {
    for (const { category, direction } of impactsOf(topic)) {
      const key = `${category} ${direction}`;
      if (!medicines.has(key)) medicines.set(key, { key, category, direction, events: [] });
      medicines.get(key).events.push(topic.label);
    }
  }
  return [...medicines.values()].sort((a, b) => b.events.length - a.events.length);
}

// Affected districts with their events and newest report. An opened row shows
// the same events as sections, so its summary shrinks to their names.
export function AreaList({ areas, levels, impactsOf, selected, onSelect, onHover }) {
  return (
    <ul className="divide-y border-y text-sm">
      {areas.map(({ name, entries }) => {
        const open = name === selected;
        return (
          <li
            key={name}
            id={rowId(name)}
            onPointerEnter={() => onHover(name)}
            onPointerLeave={() => onHover(null)}
            className={cn("scroll-mt-20 transition-colors hover:bg-muted/50", open && "bg-muted/50")}
          >
            <div className="flex items-start gap-3 py-2">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => onSelect(open ? null : name)}
                className={cn("flex w-28 shrink-0 items-center gap-2 sm:w-32 rounded-sm text-left font-medium", focusRing)}
              >
                <HeatSwatch level={levels.get(name)} />
                {name}
                <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
              </button>
              {open ? (
                <p className="text-muted-foreground">{entries.map(({ topic }) => topic.label).join(", ")}</p>
              ) : (
                <ul className="min-w-0 flex-1 space-y-1">
                  {entries.map(({ topic, district }) => (
                    <li key={topic.key} className="flex items-baseline justify-between gap-3">
                      <span>
                        {topic.label} <span className="text-muted-foreground">{signal(district)}</span>
                      </span>
                      <NewsLink report={district.reason.report} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {open && <AreaDetail name={name} entries={entries} impactsOf={impactsOf} />}
          </li>
        );
      })}
    </ul>
  );
}

export function NewsLink({ report, label = `News, ${day(report.publishedAt)}` }) {
  if (!isWebAddress(report.url)) return <span className="shrink-0 text-muted-foreground" title={report.title}>{label.replace(/^News, /, "")}</span>;
  return (
    <a
      href={report.url}
      target="_blank"
      rel="noopener noreferrer"
      title={report.title}
      aria-label={`Open news: ${report.title}`}
      className={cn("shrink-0 rounded-sm whitespace-nowrap underline underline-offset-4 hover:no-underline", focusRing)}
    >
      {label}
      <ExternalLinkIcon aria-hidden="true" className="ml-1 inline size-3.5 align-[-2px] text-muted-foreground" />
    </a>
  );
}

// One district opened: every medicine once with the events behind it, then one
// section per event with its newest finding.
function AreaDetail({ name, entries, impactsOf }) {
  const list = mergeMedicines(entries.map((entry) => entry.topic), impactsOf);
  return (
    <div className="space-y-3 pr-2 pb-3 pl-4.5">
      <section className="rounded-md border bg-background">
        <h3 className="border-b px-3 py-2 font-medium">Medicines that may be needed</h3>
        {list.length === 0 ? (
          <p className="px-3 py-2 text-muted-foreground">None mapped to these events.</p>
        ) : (
          <ul className="px-3 py-1.5">
            {list.map(({ key, category, direction, events }) => (
              <li key={key} title={category} className="flex items-baseline gap-2 py-1">
                <TrendingUpIcon
                  aria-hidden="true"
                  className={cn("size-3.5 shrink-0 self-center text-warning", direction === "decrease" && "-scale-y-100 text-info")}
                />
                <span className="shrink-0">{shortName(category)}{direction === "decrease" && " (may fall)"}</span>
                <span className="ml-auto text-right text-muted-foreground">{events.join(", ")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {entries.map((entry) => <EventSection key={entry.topic.key} name={name} {...entry} />)}
    </div>
  );
}

function EventSection({ name, topic, district }) {
  const [latest, ...earlier] = district.reports;
  const share = latest.caseReport?.shares[name];
  const cases = latest.caseReport?.cases;
  return (
    <section className="rounded-md border bg-background">
      <h3 className="flex items-baseline justify-between gap-3 border-b px-3 py-2 font-medium">
        {topic.label}
        <span className="font-normal text-muted-foreground">{district.warningOnly ? "Warning only" : plural(district.count, "report")}</span>
      </h3>
      <div className="space-y-2 px-3 py-2.5">
        {share !== undefined ? (
          <p className="flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums">{share}%</span>
            <span className="text-muted-foreground">of {cases ? `${cases.toLocaleString("en-GB")} ` : "the "}suspected cases in Sri Lanka</span>
          </p>
        ) : (
          <p>{latest.evidence[name].text}</p>
        )}
        <p><NewsLink report={latest} label={`Read on ${shortSource(latest)}, ${day(latest.publishedAt)}`} /></p>
        {earlier.length > 0 && (
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            Earlier news:
            {earlier.slice(0, EARLIER_LIMIT).map((report) => <NewsLink key={report.id} report={report} label={day(report.publishedAt)} />)}
            {earlier.length > EARLIER_LIMIT && <span>and {earlier.length - EARLIER_LIMIT} more</span>}
          </p>
        )}
      </div>
    </section>
  );
}
