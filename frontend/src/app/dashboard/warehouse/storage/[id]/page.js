import Link from "next/link";
import { formatDate, formatNumber } from "@/lib/format";
import { warehouseApi } from "@/lib/warehouse/api";
import {
  DEMO_MEASUREMENTS_NOTE,
  MISSING_MEASUREMENT_LABELS,
  dimensionsLabel,
  medicineLabel,
} from "@/lib/warehouse/format";
import { getViewer, safe } from "@/lib/warehouse/page-data";
import { updateLocationMeasurementsAction } from "@/app/dashboard/warehouse/config-actions";
import { DataTable } from "@/components/app/data-table";
import { PageHeader } from "@/components/dashboard/page-header";
import { ActionForm } from "@/components/warehouse/action-form";
import { BoxDrawing } from "@/components/warehouse/box-drawing";
import { ShelfFields } from "@/components/warehouse/dimension-fields";
import { Checkbox } from "@/components/warehouse/fields";
import { LoadError } from "@/components/warehouse/load-error";
import {
  BatchStatusBadge,
  ExpiryBadge,
  MeasurementSourceBadge,
  PhysicalStatusBadge,
  StorageBadge,
  ZoneTypeBadge,
} from "@/components/warehouse/warehouse-badges";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import styles from "@/components/warehouse/warehouse.module.css";

export const metadata = {
  title: "Storage location | PharmaTwin",
};

export default async function StorageLocationPage({ params }) {
  const { id } = await params;
  const [{ isAdmin }, [data, error], [presetData]] = await Promise.all([
    getViewer(),
    safe(warehouseApi(`/warehouse/storage/locations/${encodeURIComponent(id)}`)),
    safe(warehouseApi("/warehouse/storage/presets")),
  ]);
  if (error) {
    return (
      <>
        <PageHeader title="Storage location" mock={false} />
        <LoadError message={error} />
      </>
    );
  }

  const { location } = data;
  const presets = (presetData?.presets ?? []).filter((p) => p.isActive || p.id === location.shelf?.presetId);
  const preset = presets.find((p) => p.id === location.shelf?.presetId);

  return (
    <>
      <PageHeader
        title={location.code}
        description={`Zone ${location.zoneCode} ${location.zoneName} · rack ${location.rackCode} · level ${location.level} · ${location.distanceToDispatchM} m to dispatch`}
        mock={false}
        menu={[{ label: "Show in inventory", href: `/dashboard/warehouse/inventory?q=${encodeURIComponent(location.code)}` }]}
      >
        <Link href="/dashboard/warehouse/storage" className={buttonVariants({ variant: "outline" })}>
          Storage map
        </Link>
      </PageHeader>

      <div className={styles.row}>
        <ZoneTypeBadge zoneType={location.zoneType} />
        <StorageBadge condition={location.storageCondition} isSecure={location.isSecure} />
        <PhysicalStatusBadge status={location.physical.status} />
        <MeasurementSourceBadge source={location.shelf?.source} />
      </div>

      {location.shelf?.source === "demo" && (
        <p className={styles.note} data-tone="demo">
          {DEMO_MEASUREMENTS_NOTE}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Space and load</CardTitle>
          <CardDescription>
            {formatNumber(location.occupiedUnits)} of {formatNumber(location.capacityUnits)} units used
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PhysicalState location={location} preset={preset} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Stock here</CardTitle>
        </CardHeader>
        <CardContent>
          <StockTable location={location} />
        </CardContent>
      </Card>

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>Change the measurements</CardTitle>
            <CardDescription>
              Saved for {location.code} only. Values that would no longer hold the stock already here are refused.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={updateLocationMeasurementsAction} submitLabel="Save measurements" resetOnSuccess={false}>
              <input type="hidden" name="locationId" value={location.id} />
              <ShelfFields idPrefix="shelf" presets={presets} current={location.shelf} required />
              <Checkbox
                name="verified"
                label="Measured on site: mark these values as verified"
                defaultChecked={location.shelf?.source === "verified"}
              />
              {location.occupiedUnits > 0 && (
                <Checkbox name="confirmed" required label={`Change the measurements although ${location.code} holds ${location.occupiedUnits} units`} />
              )}
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function PhysicalState({ location, preset }) {
  const { shelf, physical } = location;
  if (!shelf) {
    return (
      <p className={styles.note}>
        This location has no measurements, so the app counts units but cannot check that cartons fit or how much they weigh.
      </p>
    );
  }
  const names = new Map(location.stock.map((item) => [item.medicineId, medicineLabel(item)]));
  const roomFor = (item) => Math.min(item.remainingUnits, location.availableUnits);
  // Without every carton size, the used space and load are only a lower bound.
  const atLeast = physical.missing.includes("stock") ? "at least " : "";
  return (
    <div className={styles.locationLayout}>
      <BoxDrawing
        box={shelf}
        clearanceCm={shelf.clearanceCm}
        usedLengthCm={shelf.lengthCm - physical.freeLengthCm}
        label={`Shelf space of ${location.code}, drawn to scale, ${physical.spacePct}% of its length used`}
        className={styles.boxLarge}
      />
      <div className={styles.stack}>
        <dl className={styles.definitionList}>
          <dt>Usable space</dt>
          <dd className={styles.num}>
            {dimensionsLabel(shelf)}
            {preset && shelf.source !== "custom" && <span className={styles.muted}> ({preset.name})</span>}
          </dd>
          <dt>Kept free on top</dt>
          <dd className={styles.num}>{shelf.clearanceCm} cm</dd>
          <dt>Shelf length used</dt>
          <dd className={styles.num}>
            {atLeast}
            {physical.spacePct}%, {Math.round(physical.freeLengthCm * 10) / 10} cm free
          </dd>
          <dt>Load</dt>
          <dd className={styles.num}>
            {atLeast}
            {Math.round(physical.loadKg * 10) / 10} of {shelf.maxLoadKg} kg ({physical.loadPct}%)
          </dd>
          {physical.remaining.map((item) => (
            <div key={item.medicineId} className={styles.contents}>
              <dt>Room for more</dt>
              <dd className={styles.num}>
                {formatNumber(roomFor(item))} {roomFor(item) === 1 ? "unit" : "units"} of {names.get(item.medicineId) ?? "this medicine"}
              </dd>
            </div>
          ))}
        </dl>
        {physical.status === "exceeded" && (
          <p className={styles.formError}>The stock recorded here does not fit these measurements. Check the measurements or move stock.</p>
        )}
        {physical.status === "not_validated" && (
          <p className={styles.note}>
            Not fully checked: {physical.missing.map((item) => MISSING_MEASUREMENT_LABELS[item]).join(", ")}.
          </p>
        )}
        <p className={`${styles.small} ${styles.muted}`}>
          The shaded part is the shelf length taken by stock. Cartons of one size are counted in full rows across the shelf,
          so the figures are cautious and not an exact 3D packing.
        </p>
      </div>
    </div>
  );
}

function StockTable({ location }) {
  return (
    <DataTable
      caption={`Stock at ${location.code}`}
      columns={[
        { key: "medicine", header: "Medicine", sortable: true },
        { key: "batch", header: "Batch" },
        { key: "expiry", header: "Expiry", sortable: true },
        { key: "units", header: "Units", sortable: true, align: "right" },
      ]}
      rows={location.stock.map((item) => ({
        id: item.batchId,
        sort: { medicine: medicineLabel(item), expiry: item.expiry.daysToExpiry, units: item.quantity },
        cells: {
          medicine: medicineLabel(item),
          batch: (
            <span className={styles.row}>
              <Link href={`/dashboard/warehouse/batches/${item.batchId}`} className={`${styles.link} ${styles.mono}`}>
                {item.batchNumber}
              </Link>
              {item.batchStatus !== "active" && <BatchStatusBadge status={item.batchStatus} />}
            </span>
          ),
          expiry: (
            <span className={styles.row}>
              <ExpiryBadge expiry={item.expiry} />
              <span className={styles.muted}>{formatDate(item.expiryDate)}</span>
            </span>
          ),
          units: formatNumber(item.quantity),
        },
      }))}
      empty={{ title: "Empty location" }}
    />
  );
}
