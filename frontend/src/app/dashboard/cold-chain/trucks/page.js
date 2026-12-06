import { coldChainApi } from "@/lib/cold-chain/api";
import { getViewer, safe } from "@/lib/warehouse/page-data";
import { FleetSection, StatRow, TRUCK_FORM_NOTE, TruckCard } from "@/components/cold-chain/fleet-cards";
import { TruckForm } from "@/components/cold-chain/fleet-forms";
import { FormSheet } from "@/components/cold-chain/form-sheet";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { ActivityIcon } from "@/components/icons/activity";
import { CircleCheckIcon } from "@/components/icons/circle-check";
import { MapPinIcon } from "@/components/icons/map-pin";
import { ShieldCheckIcon } from "@/components/icons/shield-check";
import { LoadError } from "@/components/pharmacy/ui";

export const metadata = { title: "Trucks | PharmaTwin" };

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function TruckStats({ trucks }) {
  const count = (test) => trucks.filter(test).length;
  const total = trucks.length;
  const assigned = count((t) => t.status === "assigned");
  const inUse = count((t) => t.status === "in_use");
  const refrigerated = count((t) => t.isRefrigerated);
  const withSensor = count((t) => t.device);
  return (
    <StatRow>
      <StatCard
        label="Available"
        value={count((t) => t.status === "available")}
        hint={`of ${plural(total, "truck")} · ${count((t) => t.status === "inactive")} inactive`}
        icon={CircleCheckIcon}
      />
      <StatCard label="On a trip" value={assigned + inUse} hint={`${assigned} assigned · ${inUse} in use`} icon={MapPinIcon} />
      <StatCard label="Refrigerated" value={refrigerated} hint={`${total - refrigerated} without a cooling unit`} icon={ShieldCheckIcon} />
      <StatCard label="Sensor installed" value={withSensor} hint={`${plural(total - withSensor, "truck")} without a sensor`} icon={ActivityIcon} />
    </StatRow>
  );
}

export default async function TrucksPage() {
  const { profile } = await getViewer();
  const canManage = profile?.status === "active" && ["admin", "warehouse_staff"].includes(profile.role);
  const title = "Trucks";
  const description = "Trucks for cold-chain trips: refrigeration range, installed sensor and availability.";
  if (!canManage) {
    return (
      <>
        <PageHeader title={title} description={description} mock={false} />
        <LoadError title="Not available for your role" message="Only admins and warehouse staff manage trucks." />
      </>
    );
  }

  const [[data, error], [devicesData]] = await Promise.all([safe(coldChainApi("/trucks")), safe(coldChainApi("/devices"))]);
  const trucks = data?.trucks ?? [];
  // A sensor can be installed in one truck: offer those not installed elsewhere.
  const installed = new Map(trucks.filter((t) => t.device).map((t) => [t.device.id, t.id]));
  const devicesFor = (truckId) => (devicesData?.devices ?? []).filter((d) => d.isActive && (!installed.has(d.id) || installed.get(d.id) === truckId));

  return (
    <>
      <PageHeader title={title} description={description} mock={false}>
        <FormSheet label="Add truck" icon="plus" variant="default" size="default" title="Add truck" description={TRUCK_FORM_NOTE}>
          <TruckForm devices={devicesFor(null)} />
        </FormSheet>
      </PageHeader>
      {!error && trucks.length > 0 && <TruckStats trucks={trucks} />}
      <FleetSection
        title="Fleet"
        description="Assigned and in-use statuses follow the trip workflow; deactivate trucks that are out of service."
        count={trucks.length}
        error={error}
        errorTitle="Trucks could not be loaded"
        emptyTitle="No trucks yet"
      >
        {trucks.map((truck) => (
          <TruckCard key={truck.id} truck={truck} devices={devicesFor(truck.id)} />
        ))}
      </FleetSection>
    </>
  );
}
