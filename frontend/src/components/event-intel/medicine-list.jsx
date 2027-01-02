import { TrendingUpIcon } from "lucide-react";
import { shortName } from "@/lib/event-medicine-map";
import { plural } from "./shared";

// Medicines whose demand may rise, most districts first, with the events behind each.
export function MedicineList({ topics, impactsOf }) {
  const medicines = new Map();
  for (const topic of topics) {
    for (const { category, direction } of impactsOf(topic)) {
      if (direction !== "increase") continue;
      if (!medicines.has(category)) medicines.set(category, { category, events: [], districts: new Set() });
      const medicine = medicines.get(category);
      medicine.events.push(topic.label);
      topic.affected.forEach((d) => medicine.districts.add(d.name));
    }
  }
  const list = [...medicines.values()].sort((a, b) => b.districts.size - a.districts.size);
  return (
    <section aria-labelledby="medicines-title">
      <h2 id="medicines-title" className="font-semibold">Medicines that may rise in demand</h2>
      {list.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">No medicines are mapped to this event.</p>
      ) : (
        <ul className="mt-2 divide-y border-y text-sm">
          {list.map(({ category, events, districts }) => (
            <li key={category} title={category} className="flex items-baseline gap-2.5 py-2">
              <TrendingUpIcon aria-hidden="true" className="size-4 shrink-0 self-center text-warning" />
              <span className="shrink-0 font-medium">{shortName(category)}</span>
              <span className="min-w-0 flex-1 text-muted-foreground">{events.join(", ")}</span>
              <span className="shrink-0 tabular-nums">{districts.size > 0 ? plural(districts.size, "district") : "Area not stated"}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1.5 text-xs text-muted-foreground">Based on the type of event. Not a forecast.</p>
    </section>
  );
}
