import { EmptyState } from "@/components/app/states";
import { ChangeBadge } from "@/components/dashboard/status-badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Rows arrive sorted by pharmacy, then medicine.
function pharmaciesOf(rows) {
  const groups = [];
  for (const row of rows) {
    if (groups.at(-1)?.pharmacy !== row.pharmacy) groups.push({ pharmacy: row.pharmacy, rows: [] });
    groups.at(-1).rows.push(row);
  }
  return groups;
}

// Recorded sales, not a forecast: the newest 28 days of the sales the latest
// forecast was made from, against the 28 days before. Pharmacies and the admin only.
export function RecentSales({ data, view }) {
  return (
    <section aria-labelledby="sales-title" className="space-y-3">
      <h2 id="sales-title" className="font-semibold">{view === "pharmacy" ? "Your recent sales" : "Recent sales by pharmacy"}</h2>
      {!data.run || data.rows.length === 0 ? (
        <EmptyState title="No sales history yet">
          Sales appear here once a pharmacy with a known district has at least 8 weeks of recorded sales and a forecast has been generated.
        </EmptyState>
      ) : (
        <>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Units sold {day(addDays(data.start, 28))} to {day(data.end)}, against {day(data.start)} to {day(addDays(data.start, 27))}. These are the
            newest sales in the system.
          </p>
          {/* One table per pharmacy: its name is said once, as the heading. */}
          <div className="min-w-0 space-y-6">
            {pharmaciesOf(data.rows).map(({ pharmacy, rows }) => (
              <div key={pharmacy} className="min-w-0">
                {view === "admin" && <h3 className="mb-1 text-sm font-medium">{pharmacy}</h3>}
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Medicine</TableHead>
                      <TableHead className="text-right">4 weeks before</TableHead>
                      <TableHead className="text-right">Last 4 weeks</TableHead>
                      <TableHead className="text-right">Change</TableHead>
                      <TableHead className="text-right">Days out of stock</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow key={row.key}>
                        <TableCell className="whitespace-normal">
                          <span className="block font-medium">{row.medicine}</span>
                          <span className="block text-xs text-muted-foreground">{row.category ?? "No category"} · per {row.unit}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{formatNumber(row.before)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{formatNumber(row.last)}</TableCell>
                        <TableCell className="text-right">{row.change === null ? "–" : <ChangeBadge value={row.change} />}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", row.stockoutDays ? "text-warning" : "text-muted-foreground")}>
                          {row.stockoutDays || "–"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Out-of-stock days in the last 4 weeks lower the units sold, so a fall there may be missing stock, not lower demand.
          </p>
        </>
      )}
    </section>
  );
}
