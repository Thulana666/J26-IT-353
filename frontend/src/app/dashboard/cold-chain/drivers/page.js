import { coldChainApi } from "@/lib/cold-chain/api";
import { getViewer, safe } from "@/lib/warehouse/page-data";
import { DRIVER_FORM_NOTE, DriverCard, FleetSection, StatRow } from "@/components/cold-chain/fleet-cards";
import { DriverForm } from "@/components/cold-chain/fleet-forms";
import { FormSheet } from "@/components/cold-chain/form-sheet";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { BadgeAlertIcon } from "@/components/icons/badge-alert";
import { CircleCheckIcon } from "@/components/icons/circle-check";
import { MapPinIcon } from "@/components/icons/map-pin";
import { ShieldCheckIcon } from "@/components/icons/shield-check";
import { LoadError } from "@/components/pharmacy/ui";

export const metadata = { title: "Drivers | PharmaTwin" };

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function DriverStats({ drivers }) {
  const count = (test) => drivers.filter(test).length;
  const total = drivers.length;
  const assigned = count((d) => d.status === "assigned");
  const onTrip = count((d) => d.status === "on_trip");
  const linked = count((d) => d.account);
  const expired = count((d) => d.licenceDaysLeft < 0);
  const expiring = count((d) => d.licenceDaysLeft >= 0 && d.licenceDaysLeft <= 30);
  return (
    <StatRow>
      <StatCard
        label="Available"
        value={count((d) => d.status === "available")}
        hint={`of ${plural(total, "driver")} · ${count((d) => d.status === "inactive")} inactive`}
        icon={CircleCheckIcon}
      />
      <StatCard label="On a trip" value={assigned + onTrip} hint={`${assigned} assigned · ${onTrip} on the road`} icon={MapPinIcon} />
      <StatCard label="Portal accounts" value={linked} hint={`of ${total} · ${total - linked} not linked yet`} icon={ShieldCheckIcon} />
      <StatCard label="Licence alerts" value={expired + expiring} hint={`${expired} expired · ${expiring} expire within 30 days`} icon={BadgeAlertIcon} />
    </StatRow>
  );
}

export default async function DriversPage() {
  const { profile } = await getViewer();
  const canManage = profile?.status === "active" && ["admin", "warehouse_staff"].includes(profile.role);
  const title = "Drivers";
  const description = "Drivers for cold-chain trips: contact, licence and availability.";
  if (!canManage) {
    return (
      <>
        <PageHeader title={title} description={description} mock={false} />
        <LoadError title="Not available for your role" message="Only admins and warehouse staff manage drivers." />
      </>
    );
  }

  const [data, error] = await safe(coldChainApi("/drivers"));
  const drivers = data?.drivers ?? [];
  return (
    <>
      <PageHeader title={title} description={description} mock={false}>
        <FormSheet label="Add driver" icon="plus" variant="default" size="default" title="Add driver" description={DRIVER_FORM_NOTE}>
          <DriverForm />
        </FormSheet>
      </PageHeader>
      {!error && drivers.length > 0 && <DriverStats drivers={drivers} />}
      <FleetSection
        title="Drivers"
        description="Assigned and on-trip statuses follow the trip workflow; deactivate drivers who are not working. Link each driver to the account they signed up with: drivers confirm deliveries and report issues in the Driver Portal (/driver)."
        count={drivers.length}
        error={error}
        errorTitle="Drivers could not be loaded"
        emptyTitle="No drivers yet"
      >
        {drivers.map((driver) => (
          <DriverCard key={driver.id} driver={driver} />
        ))}
      </FleetSection>
    </>
  );
}
