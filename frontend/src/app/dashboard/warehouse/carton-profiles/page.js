import { getNavItem } from "@/lib/navigation";
import { warehouseApi } from "@/lib/warehouse/api";
import { STORAGE_LABELS, cartonSummary, dimensionsLabel, medicineLabel } from "@/lib/warehouse/format";
import { getViewer, safe } from "@/lib/warehouse/page-data";
import { updateMedicineCartonAction } from "@/app/dashboard/warehouse/config-actions";
import { DataTable } from "@/components/app/data-table";
import { StatusBadge } from "@/components/app/status-badge";
import { PageHeader } from "@/components/dashboard/page-header";
import { ActionForm } from "@/components/warehouse/action-form";
import { CartonFields } from "@/components/warehouse/dimension-fields";
import { DimensionLibraryTable, NewLibraryItemForm } from "@/components/warehouse/dimension-library";
import { Checkbox } from "@/components/warehouse/fields";
import { LoadError } from "@/components/warehouse/load-error";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import styles from "@/components/warehouse/warehouse.module.css";

const PATH = "/dashboard/warehouse/carton-profiles";
const page = getNavItem(PATH);

export const metadata = {
  title: `${page.title} | PharmaTwin`,
};

export default async function CartonProfilesPage({ searchParams }) {
  const { duplicate } = await searchParams;
  const [{ isAdmin }, [profileData, profileError], [medicineData, medicineError]] = await Promise.all([
    getViewer(),
    safe(warehouseApi("/medicines/carton-profiles")),
    safe(warehouseApi("/medicines")),
  ]);
  const profiles = profileData?.profiles ?? [];
  const medicines = medicineData?.medicines ?? [];
  const error = profileError ?? medicineError;

  return (
    <>
      <PageHeader title={page.title} description={page.description} mock={false} />
      {error ? (
        <LoadError message={error} />
      ) : (
        <>
          <p className={styles.note}>
            The suggested profiles are illustrative starting sizes, not WHO, GS1 or ISO standards. Use the manufacturer&apos;s
            carton specification for a medicine whenever you have it.
          </p>

          <Card>
            <CardHeader>
              <CardTitle>Profiles</CardTitle>
              <CardDescription>
                Reusable carton sizes. {isAdmin ? "Select a row to edit it." : "A warehouse manager can change them."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DimensionLibraryTable
                kind="carton"
                items={profiles}
                usedBy={(profile) => medicines.filter((m) => m.carton?.profileId === profile.id).length}
                usedLabel="Medicines"
                duplicateHref={(profile) => `${PATH}?duplicate=${profile.id}#new`}
                canEdit={isAdmin}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Cartons of the medicines</CardTitle>
              <CardDescription>
                What the storage checks use. Each medicine keeps its own values, so editing a profile does not change them.
                {isAdmin && " Select a medicine to assign a profile or change its carton."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MedicineTable medicines={medicines} profiles={profiles} canEdit={isAdmin} />
            </CardContent>
          </Card>

          {isAdmin && (
            <Card id="new">
              <CardHeader>
                <CardTitle>New profile</CardTitle>
                <CardDescription>Measure the outside of a full, closed carton and weigh it with its contents.</CardDescription>
              </CardHeader>
              <CardContent>
                <NewLibraryItemForm kind="carton" template={profiles.find((p) => p.id === duplicate) ?? null} clearHref={`${PATH}#new`} />
              </CardContent>
            </Card>
          )}
        </>
      )}
    </>
  );
}

function MedicineTable({ medicines, profiles, canEdit }) {
  const byId = new Map(profiles.map((p) => [p.id, p]));
  const rows = medicines.map((medicine) => {
    const { carton } = medicine;
    const profile = byId.get(carton?.profileId);
    const differs = profile && (cartonSummary(profile) !== cartonSummary(carton) || profile.uprightOnly !== carton.uprightOnly);
    return {
      id: medicine.id,
      search: medicineLabel(medicine),
      sort: { medicine: medicineLabel(medicine), profile: profile?.name ?? null, weight: carton?.weightKg ?? null },
      cells: {
        medicine: (
          <div>
            <div className={styles.strong}>{medicineLabel(medicine)}</div>
            <div className={`${styles.small} ${styles.muted}`}>{STORAGE_LABELS[medicine.storageCondition]}</div>
          </div>
        ),
        profile: !carton ? (
          <StatusBadge tone="warning">Not measured</StatusBadge>
        ) : (
          <div>
            <div>{profile?.name ?? "Custom size"}</div>
            {differs && <div className={`${styles.small} ${styles.muted}`}>Changed for this medicine</div>}
          </div>
        ),
        size: carton ? <span className={styles.num}>{dimensionsLabel(carton)}</span> : "–",
        weight: carton ? `${carton.weightKg} kg` : "–",
        upright: carton ? (carton.uprightOnly ? "Keep upright" : "Any side") : "–",
      },
      detail: canEdit
        ? {
            title: medicineLabel(medicine),
            description: carton ? `Now ${cartonSummary(carton)}` : "No carton size yet, so storage locations cannot be checked for this medicine.",
            body: (
              <ActionForm action={updateMedicineCartonAction} submitLabel="Save carton" resetOnSuccess={false}>
                <input type="hidden" name="medicineId" value={medicine.id} />
                <CartonFields
                  idPrefix={`carton-${medicine.id}`}
                  profiles={profiles.filter((p) => p.isActive || p.id === carton?.profileId)}
                  current={carton}
                  required
                />
                <Checkbox name="confirmed" label="These values also apply to the cartons already in stock" />
              </ActionForm>
            ),
          }
        : undefined,
    };
  });
  return (
    <DataTable
      caption="Shipping carton of each medicine"
      searchable
      searchPlaceholder="Find a medicine"
      columns={[
        { key: "medicine", header: "Medicine", sortable: true },
        { key: "profile", header: "Profile", sortable: true },
        { key: "size", header: "Length × width × height" },
        { key: "weight", header: "Gross weight", sortable: true, align: "right" },
        { key: "upright", header: "Orientation" },
      ]}
      rows={rows}
      empty={{ title: "No medicines registered yet" }}
    />
  );
}
