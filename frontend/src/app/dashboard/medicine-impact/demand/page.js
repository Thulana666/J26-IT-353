import { unstable_rethrow } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getRecordedDemand } from "@/lib/data";
import { formatNumber } from "@/lib/format";
import { PROVENANCE_LABELS } from "@/lib/forecasts";
import { viewFor } from "@/lib/forecast-view";
import { getNavItem } from "@/lib/navigation";
import { getObserved } from "../forecasts/actions";
import { EmptyState, ErrorState } from "@/components/app/states";
import { PageHeader } from "@/components/dashboard/page-header";
import { ChangeBadge } from "@/components/dashboard/status-badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const page = getNavItem("/dashboard/medicine-impact/demand");

export const metadata = {
  title: `${page.title} | PharmaTwin`,
};

const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Recorded sales, not a forecast: the newest 28 days of the sales the latest
// forecast was made from, against the 28 days before.
export default async function DemandPage() {
  const { access } = await requireUser();
  const view = viewFor(access);
  const header = <PageHeader title={page.title} description={page.description} mock={false} />;

  let data;
  try {
    data = await getRecordedDemand({ view, access, getObserved });
  } catch (error) {
    unstable_rethrow(error);
    console.error(error);
    return (
      <>
        {header}
        <ErrorState title="Sales could not be loaded" message={error.message} />
      </>
    );
  }

  if (!data.allowed) {
    return (
      <>
        {header}
        <EmptyState title="Sales stay with each pharmacy">
          Recorded sales are private to the pharmacy that made them, so they are not shown to warehouses. Event forecasts shows where events may raise demand.
        </EmptyState>
      </>
    );
  }
  if (!data.run || data.rows.length === 0) {
    return (
      <>
        {header}
        <EmptyState title="No sales history yet">
          Sales appear here once a pharmacy with a known district has at least 8 weeks of recorded sales and a forecast has been generated.
        </EmptyState>
      </>
    );
  }

  const middle = addDays(data.start, 28);
  const synthetic = data.run.data_provenance !== "pos";
  return (
    <>
      {header}
      <p className="max-w-3xl text-sm text-muted-foreground">
        {synthetic && <span className="font-medium text-warning">{PROVENANCE_LABELS[data.run.data_provenance]}: generated sales of the SAMPLE pharmacies, not real demand. </span>}
        Units sold {day(middle)} to {day(data.end)}, against {day(data.start)} to {day(addDays(middle, -1))}. These are the newest sales in the system.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Medicine</TableHead>
            {view === "admin" && <TableHead>Pharmacy</TableHead>}
            <TableHead className="text-right">4 weeks before</TableHead>
            <TableHead className="text-right">Last 4 weeks</TableHead>
            <TableHead className="text-right">Change</TableHead>
            <TableHead className="text-right">Out-of-stock days</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell>
                <span className="block font-medium">{row.medicine}</span>
                <span className="block text-xs text-muted-foreground">{row.category ?? "No category"} · per {row.unit}</span>
              </TableCell>
              {view === "admin" && <TableCell className="text-muted-foreground">{row.pharmacy}</TableCell>}
              <TableCell className="text-right tabular-nums text-muted-foreground">{formatNumber(row.before)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatNumber(row.last)}</TableCell>
              <TableCell className="text-right">{row.change === null ? "–" : <ChangeBadge value={row.change} />}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{row.stockoutDays || "–"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        Out-of-stock days in the last 4 weeks lower the units sold, so a fall there may be missing stock, not lower demand.
      </p>
    </>
  );
}
