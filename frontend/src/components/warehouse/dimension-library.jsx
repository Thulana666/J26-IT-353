import Link from "next/link";
import { DataTable } from "@/components/app/data-table";
import { StatusBadge } from "@/components/app/status-badge";
import { ActionForm } from "@/components/warehouse/action-form";
import { BoxDrawing, boxSpan } from "@/components/warehouse/box-drawing";
import { LibraryFields } from "@/components/warehouse/dimension-fields";
import { saveLibraryItemAction, setLibraryItemActiveAction } from "@/app/dashboard/warehouse/config-actions";
import { PACKAGING_CATEGORY_LABELS, STORAGE_CATEGORY_LABELS, dimensionsLabel, toOptions } from "@/lib/warehouse/format";
import styles from "@/components/warehouse/warehouse.module.css";

// The list of carton profiles (kind "carton") or shelf presets ("shelf") and
// the form to add one. For managers, a row opens its edit form.

const CATEGORY_LABELS = { carton: PACKAGING_CATEGORY_LABELS, shelf: STORAGE_CATEGORY_LABELS };

// usedBy(item): how many medicines or locations refer to it.
// duplicateHref(item): opens the new form filled in with a copy.
export function DimensionLibraryTable({ kind, items, usedBy, usedLabel, duplicateHref, canEdit }) {
  const isShelf = kind === "shelf";
  const labels = CATEGORY_LABELS[kind];
  const maxSpanCm = Math.max(0, ...items.map(boxSpan));

  const rows = items.map((item) => ({
    id: item.id,
    search: `${item.name} ${item.description ?? ""}`,
    sort: {
      name: item.name,
      size: item.lengthCm * item.widthCm * item.heightCm,
      weight: isShelf ? item.maxLoadKg : item.weightKg,
      used: usedBy(item),
    },
    cells: {
      drawing: <BoxDrawing box={item} maxSpanCm={maxSpanCm} clearanceCm={item.clearanceCm} className={styles.boxThumb} />,
      name: (
        <div>
          <div className={styles.strong}>{item.name}</div>
          <div className={`${styles.small} ${styles.muted} ${styles.wrap}`}>{item.description}</div>
        </div>
      ),
      size: (
        <div>
          <div className={styles.num}>{dimensionsLabel(item)}</div>
          {isShelf && <div className={`${styles.small} ${styles.muted}`}>{item.clearanceCm} cm clearance</div>}
          {item.uprightOnly && <div className={`${styles.small} ${styles.muted}`}>Keep upright</div>}
        </div>
      ),
      weight: `${isShelf ? item.maxLoadKg : item.weightKg} kg`,
      category: labels[item.packagingCategory ?? item.storageCategory],
      used: usedBy(item),
      status: (
        <span className={styles.badgeRow}>
          <StatusBadge tone={item.isActive ? "success" : "neutral"}>{item.isActive ? "Active" : "Inactive"}</StatusBadge>
          {item.isExample && <StatusBadge tone="neutral">Suggested</StatusBadge>}
        </span>
      ),
    },
    actions: canEdit ? [{ label: "Duplicate", href: duplicateHref(item) }] : undefined,
    detail: canEdit
      ? {
          title: item.name,
          description: isShelf
            ? "Changes apply to locations you set up from now on. Locations already using this preset keep their measurements."
            : "Changes apply to medicines you assign from now on. Medicines already using this profile keep their carton size.",
          body: (
            <div className={styles.stack}>
              <ActionForm action={saveLibraryItemAction} submitLabel="Save" resetOnSuccess={false}>
                <input type="hidden" name="kind" value={kind} />
                <input type="hidden" name="id" value={item.id} />
                <LibraryFields idPrefix={`edit-${item.id}`} kind={kind} item={item} name={item.name} categories={toOptions(labels)} />
              </ActionForm>
              <ActionForm action={setLibraryItemActiveAction} submitLabel={item.isActive ? "Deactivate" : "Activate"} variant="outline">
                <input type="hidden" name="kind" value={kind} />
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="isActive" value={String(!item.isActive)} />
                <p className={styles.note}>
                  {item.isActive ? "An inactive entry is no longer offered in forms. Nothing that uses it changes." : "Offer this entry in forms again."}
                </p>
              </ActionForm>
            </div>
          ),
        }
      : undefined,
  }));

  return (
    <DataTable
      caption={isShelf ? "Storage dimension presets" : "Carton dimension profiles"}
      columns={[
        { key: "drawing", header: "To scale" },
        { key: "name", header: "Name", sortable: true },
        { key: "size", header: "Length × width × height", sortable: true },
        { key: "weight", header: isShelf ? "Maximum load" : "Gross weight", sortable: true, align: "right" },
        { key: "category", header: "Category" },
        { key: "used", header: usedLabel, sortable: true, align: "right" },
        { key: "status", header: "Status" },
      ]}
      rows={rows}
      empty={{ title: isShelf ? "No presets yet" : "No profiles yet" }}
    />
  );
}

// template: an item to copy (Duplicate), or null.
export function NewLibraryItemForm({ kind, template, clearHref }) {
  return (
    <ActionForm key={template?.id ?? "new"} action={saveLibraryItemAction} submitLabel={kind === "shelf" ? "Add preset" : "Add profile"}>
      <input type="hidden" name="kind" value={kind} />
      {template && (
        <p className={styles.note}>
          Copy of {template.name}.{" "}
          <Link href={clearHref} className={styles.link}>
            Start empty instead
          </Link>
        </p>
      )}
      <LibraryFields
        idPrefix={`new-${kind}`}
        kind={kind}
        item={template}
        name={template ? `${template.name} (copy)` : ""}
        categories={toOptions(CATEGORY_LABELS[kind])}
      />
    </ActionForm>
  );
}
