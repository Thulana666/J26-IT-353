import { ErrorState } from "@/components/app/states";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PROVENANCE_LABELS } from "@/lib/forecasts";

const stamp = (iso) =>
  iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Asia/Colombo" }) : "–";
const day = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");

// Admin only: is the forecasting pipeline working, and on which data.
export function ForecastSystem({ system, run, registry }) {
  const model = system?.ok ? system.model : null;
  const runs = system?.ok ? system.runs : [];
  const modelReady = model?.status === "ok";
  return (
    <section aria-labelledby="system-title" className="space-y-3">
      <h2 id="system-title" className="font-semibold">Forecasting system</h2>
      {!system?.ok && <ErrorState title="Status could not be loaded" message={system?.error ?? "Unknown error"} />}
      <dl className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Model service</dt>
          <dd className={modelReady ? undefined : "text-warning"}>{modelReady ? `Ready · ${model.model_version}` : (model?.message ?? "Not reachable")}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Last successful forecast</dt>
          <dd>{run ? stamp(run.finished_at ?? run.started_at) : "None yet"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Data used</dt>
          <dd>{run ? (PROVENANCE_LABELS[run.data_provenance] ?? run.data_provenance) : "–"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Sales history</dt>
          <dd>{run ? `${day(run.history_start)} to ${day(run.history_end)}` : "–"}</dd>
        </div>
        {registry && (
          <>
            <div>
              <dt className="text-muted-foreground">Pharmacies with a district</dt>
              <dd>
                {registry.pharmaciesWithDistrict} of {registry.pharmacies} active
                <span className="block text-xs text-muted-foreground">Only these can be forecast or shown locally</span>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Warehouses</dt>
              <dd>
                {registry.warehouses} registered
                <span className="block text-xs text-muted-foreground">{registry.warehousesWithDistrict} with a district; their view is national</span>
              </dd>
            </div>
          </>
        )}
      </dl>
      {runs.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="text-sm underline underline-offset-4 hover:no-underline">Recent forecast runs</CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Started</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Data</TableHead>
                  <TableHead className="text-right">Series</TableHead>
                  <TableHead>Model</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{stamp(r.started_at)}</TableCell>
                    <TableCell className={r.status === "failed" ? "text-destructive" : undefined} title={r.error_message ?? undefined}>{r.status}</TableCell>
                    <TableCell>{PROVENANCE_LABELS[r.data_provenance] ?? r.data_provenance}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.series_count ?? "–"}</TableCell>
                    <TableCell className="text-muted-foreground">{r.model_version}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}
