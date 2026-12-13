import Link from "next/link";
import { coldChainApi } from "@/lib/cold-chain/api";
import { formatAge } from "@/lib/cold-chain/format";
import { getViewer, safe } from "@/lib/warehouse/page-data";
import { RegisterDeviceForm } from "@/components/cold-chain/device-forms";
import { DeviceCard, FleetSection, StatRow } from "@/components/cold-chain/fleet-cards";
import { FormSheet } from "@/components/cold-chain/form-sheet";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { ActivityIcon } from "@/components/icons/activity";
import { CircleCheckIcon } from "@/components/icons/circle-check";
import { LayoutGridIcon } from "@/components/icons/layout-grid";
import { RefreshCwIcon } from "@/components/icons/refresh-cw";
import { LoadError } from "@/components/pharmacy/ui";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Sensor devices | PharmaTwin" };

const MANAGER_ROLES = ["admin", "warehouse_staff"];

const READING_EXAMPLE = `POST /api/cold-chain/readings
X-Device-Id: ESP32-001
X-Device-Key: <key shown once at registration>
Content-Type: application/json

{ "recordedAt": "2026-10-17T03:00:00Z", "temperatureC": 5.4, "humidityPct": 62.1,
  "latitude": 6.9271, "longitude": 79.8612, "speedKmh": 38.5 }`;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function DeviceStats({ devices, now }) {
  const count = (test) => devices.filter(test).length;
  const total = devices.length;
  const active = count((d) => d.isActive);
  const simulators = count((d) => d.deviceType === "simulator");
  const latest = devices.filter((d) => d.lastSeenAt).sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))[0];
  return (
    <StatRow>
      <StatCard label="Active" value={active} hint={`of ${plural(total, "device")} · ${total - active} deactivated`} icon={CircleCheckIcon} />
      <StatCard label="Reporting now" value={count((d) => d.activeShipment)} hint="assigned to a monitored shipment" icon={ActivityIcon} />
      <StatCard label="ESP32 loggers" value={total - simulators} hint={`${plural(simulators, "simulator")} for test data`} icon={LayoutGridIcon} />
      <StatCard
        label="Latest reading"
        value={latest ? formatAge(Math.max(0, Math.round((now - Date.parse(latest.lastSeenAt)) / 1000))) : "None yet"}
        hint={latest ? `from ${latest.deviceCode}` : "no device has sent readings"}
        icon={RefreshCwIcon}
      />
    </StatRow>
  );
}

// Devices and trucks, with the time they were loaded (for "3 h ago").
async function loadDevices() {
  const [[data, error], [trucksData, trucksError]] = await Promise.all([safe(coldChainApi("/devices")), safe(coldChainApi("/trucks"))]);
  return { data, error, trucksData, trucksError, now: Date.now() };
}

export default async function DevicesPage() {
  const { profile } = await getViewer();
  const canView = profile?.status === "active" && MANAGER_ROLES.includes(profile.role);
  const isAdmin = canView && profile.role === "admin";
  const title = "Sensor devices";
  const description = "ESP32 loggers and development simulators that send cold-chain readings.";
  const startMonitoring = (
    <Button variant="outline" nativeButton={false} render={<Link href="/dashboard/cold-chain/start" />}>
      Start monitoring
    </Button>
  );
  if (!canView) {
    return (
      <>
        <PageHeader title={title} description={description} mock={false}>
          {startMonitoring}
        </PageHeader>
        <LoadError title="Not available for your role" message="Only admins and warehouse staff can see sensor devices." />
      </>
    );
  }

  const { data, error, trucksData, trucksError, now } = await loadDevices();
  const devices = data?.devices ?? [];
  // The truck each device is installed in; unknown (undefined) if trucks could not be loaded.
  const installedIn = new Map((trucksData?.trucks ?? []).filter((t) => t.device).map((t) => [t.device.id, t]));
  const truckOf = (device) => (trucksError ? undefined : (installedIn.get(device.id) ?? null));

  return (
    <>
      <PageHeader title={title} description={description} mock={false}>
        {startMonitoring}
        {isAdmin && (
          <FormSheet
            label="Register device"
            icon="plus"
            variant="default"
            size="default"
            title="Register a device"
            description="Each device gets its own key, shown once. The backend stores only its hash, never the Supabase secret key; a device can only post readings for the shipment it is assigned to."
          >
            <RegisterDeviceForm />
          </FormSheet>
        )}
      </PageHeader>
      {!error && devices.length > 0 && <DeviceStats devices={devices} now={now} />}
      <FleetSection
        title="Devices"
        description={
          isAdmin ? "Deactivate a device to refuse its readings; rotate its key if it may have leaked." : "Only admins can register devices or change their keys."
        }
        count={devices.length}
        error={error}
        errorTitle="Devices could not be loaded"
        emptyTitle="No devices registered yet"
      >
        {devices.map((device) => (
          <DeviceCard key={device.id} device={device} truck={truckOf(device)} isAdmin={isAdmin} now={now} />
        ))}
      </FleetSection>

      <Card>
        <CardHeader>
          <CardTitle>Device API</CardTitle>
          <CardDescription>
            What an ESP32 sends to the backend. Readings may be batched as {"{ \"readings\": [...] }"} (up to 300). Drop readings from the
            device buffer on any 2xx or 4xx answer; retry only on 5xx or no answer. Full contract: docs/component-2-cold-chain.md.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs">{READING_EXAMPLE}</pre>
        </CardContent>
      </Card>
    </>
  );
}
