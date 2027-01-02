import Link from "next/link";
import { formatDate, formatNumber } from "@/lib/format";
import { getNavItem } from "@/lib/navigation";
import { warehouseApi } from "@/lib/warehouse/api";
import { EXPIRY_LABELS, STORAGE_LABELS, daysLabel, locationPath, medicineLabel } from "@/lib/warehouse/format";
import { cleanParams, getWarehouses, safe } from "@/lib/warehouse/page-data";
import { DataTable } from "@/components/app/data-table";
import { DetailList } from "@/components/app/detail-sheet";
import { FilterBar } from "@/components/app/filter-bar";
import { PageHeader } from "@/components/dashboard/page-header";
import { PagePagination } from "@/components/dashboard/page-pagination";
import { SelectField, TextField } from "@/components/warehouse/fields";
import { LoadError } from "@/components/warehouse/load-error";
import {
  BatchStatusBadge,
  ExpiryBadge,
  StorageBadge,
  ZoneTypeBadge,
} from "@/components/warehouse/warehouse-badges";
import { buttonVariants } from "@/components/ui/button";

const page = getNavItem("/dashboard/warehouse/inventory");
const BASE_PATH = "/dashboard/warehouse/inventory";

export const metadata = {
  title: `${page.title} | PharmaTwin`,
};

const COLUMNS = [
  { key: "medicine", header: "Medicine", sortable: true },
  { key: "batch", header: "Batch", sortable: true },
  { key: "expiry", header: "Expiry", sortable: true },
  { key: "location", header: "Location", sortable: true },
  { key: "units", header: "Units", sortable: true, align: "right" },
];

export default async function InventoryPage({ searchParams }) {
  const params = await searchParams;
  const filters = cleanParams({
    q: params.q,
    expiryStatus: params.expiryStatus,
    zoneType: params.zoneType,
    warehouseId: params.warehouseId,
  });

  const [[result, error], [warehouses]] = await Promise.all([
    safe(warehouseApi("/warehouse/inventory", { query: { ...filters, page: params.page, pageSize: 50 } })),
    safe(getWarehouses()),
  ]);

  const rows = (result?.items ?? []).map((item) => {
    const batchHref = `/dashboard/warehouse/batches/${item.batchId}`;
    return {
      id: item.stockId,
      sort: {
        medicine: medicineLabel(item),
        batch: item.batchNumber,
        expiry: item.expiry?.daysToExpiry ?? null,
        location: locationPath(item),
        units: item.quantity,
      },
      cells: {
        medicine: (
          <div className="grid gap-1">
            <span className="font-medium">{medicineLabel(item)}</span>
            <StorageBadge condition={item.storageCondition} isControlled={item.isControlled} />
          </div>
        ),
        batch: (
          <div className="grid justify-items-start gap-1">
            <Link href={batchHref} className="font-mono text-sm underline-offset-4 hover:underline">
              {item.batchNumber}
            </Link>
            {item.batchStatus !== "active" && <BatchStatusBadge status={item.batchStatus} />}
          </div>
        ),
        expiry: (
          <div className="grid justify-items-start gap-1">
            <ExpiryBadge expiry={item.expiry} showDays />
            <span className="text-xs text-muted-foreground">{formatDate(item.expiryDate)}</span>
          </div>
        ),
        location: (
          <div className="grid justify-items-start gap-1">
            <span className="font-mono text-sm">{locationPath(item)}</span>
            <ZoneTypeBadge zoneType={item.zoneType} />
          </div>
        ),
        units: formatNumber(item.quantity),
      },
      actions: [
        { label: "Open batch (move, dispatch, adjust)", href: batchHref },
        { label: "FEFO and expiry", href: "/dashboard/warehouse/fefo" },
      ],
      detail: {
        title: medicineLabel(item),
        description: `Batch ${item.batchNumber}`,
        body: (
          <DetailList
            items={[
              ["Batch", <span key="b" className="font-mono">{item.batchNumber}</span>],
              ["Batch status", <BatchStatusBadge key="s" status={item.batchStatus} />],
              ["Expiry", <ExpiryBadge key="e" expiry={item.expiry} />],
              ["Expiry date", `${formatDate(item.expiryDate)} (${daysLabel(item.expiry?.daysToExpiry)})`],
              ["Location", <span key="l" className="font-mono">{locationPath(item)}</span>],
              ["Zone", item.zoneType === "quarantine" ? "Quarantine" : "Storage"],
              ["Units here", formatNumber(item.quantity)],
              ["Storage", STORAGE_LABELS[item.storageCondition] ?? item.storageCondition],
              ["Controlled", item.isControlled ? "Yes" : "No"],
            ]}
          />
        ),
        footer: (
          <Link href={batchHref} className={buttonVariants({ variant: "default" })}>
            Open batch
          </Link>
        ),
      },
    };
  });

  return (
    <>
      <PageHeader
        title={page.title}
        description={page.description}
        mock={false}
        menu={[
          { label: "FEFO and expiry", href: "/dashboard/warehouse/fefo" },
          { label: "Movement history", href: "/dashboard/warehouse/movements" },
          { label: "Storage map", href: "/dashboard/warehouse/storage" },
        ]}
      >
        <Link href="/dashboard/warehouse/allocation" className={buttonVariants({ variant: "default" })}>
          Receive stock
        </Link>
      </PageHeader>

      {error ? (
        <LoadError message={error} />
      ) : (
        <section className="flex flex-col gap-3">
          <DataTable
            columns={COLUMNS}
            rows={rows}
            pageSize={0}
            caption="Stock by batch and location"
            empty={{
              title: Object.keys(filters).length > 0 ? "No stock matches these filters" : "No stock recorded yet",
              description: "Received batches appear here with their location and expiry.",
            }}
            toolbar={
              <FilterBar clearHref={BASE_PATH} hasFilters={Object.keys(filters).length > 0}>
                <TextField
                  id="q"
                  label="Search"
                  defaultValue={filters.q}
                  placeholder="Medicine, batch or location"
                  fieldClassName="w-full sm:w-64"
                />
                <SelectField
                  id="expiryStatus"
                  label="Expiry"
                  defaultValue={filters.expiryStatus ?? ""}
                  placeholder="All"
                  fieldClassName="w-36"
                  options={Object.entries(EXPIRY_LABELS).map(([value, label]) => ({ value, label }))}
                />
                <SelectField
                  id="zoneType"
                  label="Zone"
                  defaultValue={filters.zoneType ?? ""}
                  placeholder="All zones"
                  fieldClassName="w-36"
                  options={[
                    { value: "storage", label: "Storage" },
                    { value: "quarantine", label: "Quarantine" },
                  ]}
                />
                {warehouses?.length > 1 && (
                  <SelectField
                    id="warehouseId"
                    label="Warehouse"
                    defaultValue={filters.warehouseId ?? ""}
                    placeholder="All warehouses"
                    fieldClassName="w-48"
                    options={warehouses.map((w) => ({ value: w.id, label: `${w.code} – ${w.name}` }))}
                  />
                )}
              </FilterBar>
            }
          />
          {result.total > 0 && (
            <p className="text-xs text-muted-foreground">
              {formatNumber(result.total)} record{result.total === 1 ? "" : "s"}, {formatNumber(result.totalUnits)} units.
              Listed earliest expiry first (FEFO order); column sorting applies to this page.
            </p>
          )}
          <PagePagination page={result.page} pageCount={result.pageCount} basePath={BASE_PATH} params={filters} />
        </section>
      )}
    </>
  );
}
