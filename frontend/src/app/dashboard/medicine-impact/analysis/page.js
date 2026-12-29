import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { getMedicineImpacts } from "@/lib/data";
import { getNavItem } from "@/lib/navigation";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const page = getNavItem("/dashboard/medicine-impact/analysis");

export const metadata = {
  title: `${page.title} | PharmaTwin`,
};

const link = "underline underline-offset-4 hover:text-foreground";

// Which medicine categories the events of the period may affect, from stored
// impacts or the reference list. Direction only: no event here has a measured
// effect on sales, so no percentage is shown.
export default async function ImpactAnalysisPage() {
  let data;
  try {
    data = await getMedicineImpacts();
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return (
      <>
        <PageHeader title={page.title} description={page.description} mock={false} />
        <ErrorState title="Medicine impacts could not be loaded" message={error.message} />
      </>
    );
  }

  return (
    <>
      <PageHeader title={page.title} description={page.description} mock={false} />
      <p className="max-w-3xl text-sm text-muted-foreground">
        Each link says which medicines an event <em>may</em> need more of, not by how much. It comes from{" "}
        {data.storedImpacts > 0 ? "impacts stored for the event or " : ""}a fixed list by event type that a pharmacist should check.
        Events are those in analysed news in the last {data.periodDays} days; see{" "}
        <Link href="/dashboard/medicine-impact" className={link}>Event Overview</Link> for where they are reported and{" "}
        <Link href="/dashboard/medicine-impact/forecasts" className={link}>Event forecasts</Link> for expected quantities.
      </p>
      {data.medicines.length === 0 ? (
        <EmptyState title={data.migrationMissing ? "Event analysis is not set up" : "No event is linked to a medicine"}>
          Links appear once analysed news describes an event in Sri Lanka whose type is on the reference list.
        </EmptyState>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Medicine category</TableHead>
              <TableHead>Possible change</TableHead>
              <TableHead>Events</TableHead>
              <TableHead>Reported in</TableHead>
              <TableHead>Why</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.medicines.map((m) => {
              const reasons = [...new Set(m.events.map((e) => e.why).filter(Boolean))];
              return (
                <TableRow key={m.category} className="align-top">
                  <TableCell>
                    <span className="block font-medium">{m.short}</span>
                    {m.short !== m.category && <span className="block text-xs text-muted-foreground">{m.category}</span>}
                  </TableCell>
                  <TableCell>May increase</TableCell>
                  <TableCell className="max-w-64 whitespace-normal">{m.events.map((e) => e.label).join(", ")}</TableCell>
                  <TableCell className="max-w-64 whitespace-normal text-muted-foreground">
                    {m.districts.length === 0
                      ? "District not stated"
                      : m.districts.length > 6
                        ? `${m.districts.slice(0, 6).join(", ")} and ${m.districts.length - 6} more`
                        : m.districts.join(", ")}
                  </TableCell>
                  <TableCell className="max-w-80 whitespace-normal text-muted-foreground">
                    {reasons.join("; ") || "–"}
                    <span className="block text-xs">
                      {m.events.some((e) => e.source === "stored") ? "Stored impact" : "Reference list, not yet reviewed"}
                    </span>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </>
  );
}
