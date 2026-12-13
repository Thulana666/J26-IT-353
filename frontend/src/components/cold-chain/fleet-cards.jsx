import Link from "next/link";
import { Clock, Cpu, IdCard, Navigation, Radio, Smartphone, Snowflake, Truck } from "lucide-react";
import {
  linkDriverAccountAction,
  setDeviceActiveAction,
  setDriverStatusAction,
  setTruckStatusAction,
  unlinkDriverAccountAction,
} from "@/app/dashboard/cold-chain/actions";
import { DRIVER_STATUS, TRIP_STATUS, TRUCK_STATUS, TRUCK_TYPES, formatAge, formatDate, formatDateTime, rangeLabel } from "@/lib/cold-chain/format";
import { MapBadge, ToneBadge } from "@/components/cold-chain/badges";
import { RotateKeyButton } from "@/components/cold-chain/device-forms";
import { DriverForm, TruckForm } from "@/components/cold-chain/fleet-forms";
import { FormSheet } from "@/components/cold-chain/form-sheet";
import { ActionForm, InlineAction, TextField } from "@/components/pharmacy/forms";
import { EmptyState, LoadError } from "@/components/pharmacy/ui";
import { cn } from "@/lib/utils";

// Trucks, drivers and sensor devices as cards: who or what it is at the top,
// its details in labelled rows, and its actions at the bottom.

export const TRUCK_FORM_NOTE = "Temperature-controlled shipments can only be allocated to refrigerated trucks whose range covers their limits.";
export const DRIVER_FORM_NOTE = "A driver can be allocated to one live trip at a time, and only with a valid licence.";

// The figure tiles above a list.
export function StatRow({ children }) {
  return <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{children}</div>;
}

// A titled grid of cards, with the list's error and empty states.
export function FleetSection({ title, description, count, error, errorTitle, emptyTitle, children }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-base font-medium">
          {title}
          {!error && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground tabular-nums">{count}</span>}
        </h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {error ? (
        <LoadError title={errorTitle} message={error} />
      ) : count === 0 ? (
        <EmptyState title={emptyTitle} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>
      )}
    </section>
  );
}

function EntityCard({ children }) {
  return (
    <article className="flex flex-col rounded-xl bg-card text-sm text-card-foreground ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/20">
      {children}
    </article>
  );
}

const TILE_TONES = {
  sky: "bg-sky-500/10 text-sky-400",
  violet: "bg-violet-500/10 text-violet-300",
  gray: "bg-muted text-muted-foreground",
};

function IconTile({ icon: Icon, tone = "gray" }) {
  return (
    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", TILE_TONES[tone])} aria-hidden="true">
      <Icon className="size-5" />
    </span>
  );
}

function CardTop({ media, title, subtitle, badges }) {
  return (
    <div className="flex items-start gap-3 p-4">
      {media}
      <div className="min-w-0 flex-1">
        <div className="truncate text-base font-medium">{title}</div>
        {subtitle && (
          <div className="truncate text-xs text-muted-foreground" title={typeof subtitle === "string" ? subtitle : undefined}>
            {subtitle}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap justify-end gap-1">{badges}</div>
    </div>
  );
}

function Details({ children }) {
  return <dl className="flex flex-col gap-2.5 border-t border-border/60 px-4 py-3">{children}</dl>;
}

function Detail({ icon: Icon, label, children }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <dt className="w-24 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">{children}</dd>
    </div>
  );
}

function Notes({ children }) {
  if (!children) return null;
  return (
    <p className="line-clamp-2 px-4 pb-3 text-xs text-muted-foreground" title={children}>
      {children}
    </p>
  );
}

function CardActions({ children }) {
  return <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border/60 px-4 py-3">{children}</div>;
}

const Muted = ({ children }) => <span className="text-muted-foreground">{children}</span>;

// The live trip (allocated or in transit) a truck or driver is on.
function TripLink({ trip }) {
  if (!trip) return <Muted>Not on a trip</Muted>;
  return (
    <>
      <Link href={`/dashboard/cold-chain/${trip.shipmentId}`} className="font-medium underline-offset-4 hover:underline">
        {trip.shipmentNumber}
      </Link>
      <MapBadge map={TRIP_STATUS} value={trip.tripStatus} />
    </>
  );
}

// Activate / deactivate; only offered while not on a trip (the backend refuses otherwise).
function StatusToggle({ action, fields, status }) {
  if (status !== "available" && status !== "inactive") return null;
  const activate = status === "inactive";
  return <InlineAction action={action} fields={{ ...fields, active: String(activate) }} label={activate ? "Activate" : "Deactivate"} variant="ghost" />;
}

// ---------------------------------------------------------------------------
// Trucks
// ---------------------------------------------------------------------------

//   devices: sensors that can be installed in this truck
export function TruckCard({ truck, devices }) {
  const sensor = truck.device;
  return (
    <EntityCard>
      <CardTop
        media={<IconTile icon={Truck} tone={truck.isRefrigerated ? "sky" : "gray"} />}
        title={<span className="font-mono tracking-wide">{truck.registrationNumber}</span>}
        subtitle={TRUCK_TYPES[truck.truckType] ?? truck.truckType}
        badges={<MapBadge map={TRUCK_STATUS} value={truck.status} />}
      />
      <Details>
        <Detail icon={Snowflake} label="Holds">
          {truck.isRefrigerated ? <span className="tabular-nums">{rangeLabel(truck.minTempC, truck.maxTempC, "°C")}</span> : <Muted>Not refrigerated</Muted>}
        </Detail>
        <Detail icon={Cpu} label="Sensor">
          {sensor ? (
            <>
              <span className="font-mono text-xs">{sensor.deviceCode}</span>
              {sensor.deviceType === "simulator" && <ToneBadge tone="violet">Simulator</ToneBadge>}
              {!sensor.isActive && <ToneBadge tone="gray">Deactivated</ToneBadge>}
            </>
          ) : (
            <Muted>None installed</Muted>
          )}
        </Detail>
        <Detail icon={Navigation} label="Trip">
          <TripLink trip={truck.activeTrip} />
        </Detail>
      </Details>
      <Notes>{truck.notes}</Notes>
      <CardActions>
        <FormSheet label="Edit" icon="pencil" title={`Edit ${truck.registrationNumber}`} description={TRUCK_FORM_NOTE}>
          <TruckForm truck={truck} devices={devices} />
        </FormSheet>
        <StatusToggle action={setTruckStatusAction} fields={{ truckId: truck.id }} status={truck.status} />
      </CardActions>
    </EntityCard>
  );
}

// ---------------------------------------------------------------------------
// Drivers
// ---------------------------------------------------------------------------

const initials = (name) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("") || "?";

function LicenceState({ daysLeft }) {
  if (daysLeft < 0) return <ToneBadge tone="red">Expired</ToneBadge>;
  if (daysLeft <= 30) return <ToneBadge tone="amber">Expires in {daysLeft} d</ToneBadge>;
  return null;
}

function PortalAccount({ driver }) {
  if (driver.account) {
    return (
      <>
        <span className="min-w-0 truncate" title={driver.account.email}>
          {driver.account.email}
        </span>
        <InlineAction
          action={unlinkDriverAccountAction}
          fields={{ driverId: driver.id }}
          label="Unlink"
          variant="ghost"
          size="xs"
          confirm={`Unlink ${driver.account.email}? It becomes a plain user account and loses Driver Portal access.`}
        />
      </>
    );
  }
  return (
    <>
      <Muted>Not linked</Muted>
      <FormSheet
        label="Link account"
        icon="link"
        size="xs"
        title={`Link ${driver.fullName}'s account`}
        description="The driver signs up on the normal Sign up page; enter the email they signed up with. Once linked, they confirm deliveries and report issues in the Driver Portal (/driver)."
      >
        <ActionForm action={linkDriverAccountAction} submitLabel="Link account" pendingLabel="Linking…">
          <input type="hidden" name="driverId" value={driver.id} />
          <TextField id={`account-${driver.id}`} name="email" type="email" required label="Driver's sign-in email" placeholder="driver@example.com" />
        </ActionForm>
      </FormSheet>
    </>
  );
}

export function DriverCard({ driver }) {
  return (
    <EntityCard>
      <CardTop
        media={
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium" aria-hidden="true">
            {initials(driver.fullName)}
          </span>
        }
        title={driver.fullName}
        subtitle={[driver.phone, driver.email].filter(Boolean).join(" · ")}
        badges={<MapBadge map={DRIVER_STATUS} value={driver.status} />}
      />
      <Details>
        <Detail icon={IdCard} label="Licence">
          <span className="font-mono text-xs">{driver.licenceNumber}</span>
          <span className="text-xs text-muted-foreground">until {formatDate(driver.licenceExpiry)}</span>
          <LicenceState daysLeft={driver.licenceDaysLeft} />
        </Detail>
        <Detail icon={Smartphone} label="Portal">
          <PortalAccount driver={driver} />
        </Detail>
        <Detail icon={Navigation} label="Trip">
          <TripLink trip={driver.activeTrip} />
        </Detail>
      </Details>
      <Notes>{driver.notes}</Notes>
      <CardActions>
        <FormSheet label="Edit" icon="pencil" title={`Edit ${driver.fullName}`} description={DRIVER_FORM_NOTE}>
          <DriverForm driver={driver} />
        </FormSheet>
        <StatusToggle action={setDriverStatusAction} fields={{ driverId: driver.id }} status={driver.status} />
      </CardActions>
    </EntityCard>
  );
}

// ---------------------------------------------------------------------------
// Sensor devices
// ---------------------------------------------------------------------------

//   truck: the truck it is installed in, null for none, undefined if unknown
//   now:   render time (ms), for "3 h ago"
export function DeviceCard({ device, truck, isAdmin, now }) {
  const simulator = device.deviceType === "simulator";
  const age = device.lastSeenAt ? Math.max(0, Math.round((now - Date.parse(device.lastSeenAt)) / 1000)) : null;
  return (
    <EntityCard>
      <CardTop
        media={<IconTile icon={Cpu} tone={simulator ? "violet" : "sky"} />}
        title={<span className="font-mono">{device.deviceCode}</span>}
        subtitle={device.name}
        badges={
          <>
            {simulator ? (
              <ToneBadge tone="violet" title="Development simulator: its readings are test data, never real sensor data">
                Simulator
              </ToneBadge>
            ) : (
              <ToneBadge tone="blue">ESP32</ToneBadge>
            )}
            {device.isActive ? <ToneBadge tone="green">Active</ToneBadge> : <ToneBadge tone="gray">Deactivated</ToneBadge>}
          </>
        }
      />
      <Details>
        <Detail icon={Radio} label="Reporting for">
          {device.activeShipment ? (
            <>
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              <Link href={`/dashboard/cold-chain/${device.activeShipment.shipmentId}`} className="font-medium underline-offset-4 hover:underline">
                {device.activeShipment.shipmentNumber}
              </Link>
            </>
          ) : (
            <Muted>No shipment</Muted>
          )}
        </Detail>
        <Detail icon={Clock} label="Last reading">
          {age !== null ? <span title={formatDateTime(device.lastSeenAt)}>{formatAge(age)}</span> : <Muted>Never</Muted>}
        </Detail>
        {truck !== undefined && (
          <Detail icon={Truck} label="Installed in">
            {truck ? <span className="font-mono text-xs">{truck.registrationNumber}</span> : <Muted>No truck</Muted>}
          </Detail>
        )}
      </Details>
      <Notes>{device.notes}</Notes>
      {isAdmin && (
        <CardActions>
          <InlineAction
            action={setDeviceActiveAction}
            fields={{ deviceId: device.id, isActive: String(!device.isActive) }}
            label={device.isActive ? "Deactivate" : "Activate"}
            variant="ghost"
            confirm={device.isActive ? `Deactivate ${device.deviceCode}? Its readings are refused until it is activated again.` : undefined}
          />
          <RotateKeyButton deviceId={device.id} deviceCode={device.deviceCode} />
        </CardActions>
      )}
    </EntityCard>
  );
}
