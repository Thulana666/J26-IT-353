"use client";

import { useEffect, useRef, useState } from "react";
import { BoxDrawing } from "@/components/warehouse/box-drawing";
import { Checkbox, SelectField, TextField } from "@/components/warehouse/fields";
import { cartonSummary, shelfSummary } from "@/lib/warehouse/format";
import styles from "./warehouse.module.css";

// Fields for physical dimensions. Choosing a carton profile or a shelf preset
// fills them in; every value can still be changed, and the values in the form
// are what is saved.

// Fields with a common state, put back to `initial` when the form resets.
function useFields(initial) {
  const [values, setValues] = useState(initial);
  const ref = useRef(null);
  const initialRef = useRef(initial);
  useEffect(() => {
    const form = ref.current?.closest("form");
    const onReset = () => setValues(initialRef.current);
    form?.addEventListener("reset", onReset);
    return () => form?.removeEventListener("reset", onReset);
  }, []);
  const field = (key) => ({ value: values[key], onChange: (event) => setValues((v) => ({ ...v, [key]: event.target.value })) });
  return { ref, values, setValues, field };
}

const asText = (value) => (value === undefined || value === null ? "" : String(value));

function DimensionInput({ id, label, required, max = 5000, min = 1, step = "0.1", unit = "cm", ...props }) {
  return <TextField id={id} label={`${label} (${unit})`} type="number" inputMode="decimal" min={min} max={max} step={step} required={required} {...props} />;
}

function cartonValues(source) {
  return {
    choice: source?.profileId ?? "",
    lengthCm: asText(source?.lengthCm),
    widthCm: asText(source?.widthCm),
    heightCm: asText(source?.heightCm),
    weightKg: asText(source?.weightKg),
    uprightOnly: source?.uprightOnly ?? false,
  };
}

// The shipping carton of a medicine. profiles: active ones; current: the
// medicine's own carton, if it has one. required: all values must be given.
export function CartonFields({ idPrefix, profiles, current = null, required = false }) {
  const { ref, values, setValues, field } = useFields(cartonValues(current));
  const profile = profiles.find((p) => p.id === values.choice);
  const differs =
    profile &&
    (["lengthCm", "widthCm", "heightCm", "weightKg"].some((key) => values[key] !== asText(profile[key])) ||
      values.uprightOnly !== profile.uprightOnly);
  // All or none: one filled-in value makes the others necessary.
  const needed = required || Boolean(values.lengthCm || values.widthCm || values.heightCm || values.weightKg);

  function choose(event) {
    const chosen = profiles.find((p) => p.id === event.target.value);
    setValues((v) => (chosen ? cartonValues({ ...chosen, profileId: chosen.id }) : { ...v, choice: "" }));
  }

  return (
    <fieldset ref={ref} className={styles.fieldset}>
      <legend>Shipping Carton Specifications</legend>
      <div className={styles.dimensionLayout}>
        <div className={styles.formGrid}>
          <SelectField
            id={`${idPrefix}-profile`}
            name="cartonProfileId"
            label="Carton profile"
            full
            value={values.choice}
            onChange={choose}
            placeholder="Custom size"
            options={profiles.map((p) => ({ value: p.id, label: `${p.name} – ${cartonSummary(p)}` }))}
            hint={
              differs
                ? `Changed from the ${profile.name} profile. The values below are saved for this medicine.`
                : needed
                  ? "Fills in the values below. Use the manufacturer's figures where you have them."
                  : "Fills in the values below. Leave them empty if the carton is not measured yet; the fit is then not checked."
            }
          />
          <DimensionInput id={`${idPrefix}-length`} name="cartonLengthCm" label="Length" required={needed} {...field("lengthCm")} />
          <DimensionInput id={`${idPrefix}-width`} name="cartonWidthCm" label="Width" required={needed} {...field("widthCm")} />
          <DimensionInput id={`${idPrefix}-height`} name="cartonHeightCm" label="Height" required={needed} {...field("heightCm")} />
          <DimensionInput id={`${idPrefix}-weight`} name="cartonWeightKg" label="Gross weight" unit="kg" min={0.01} step="0.001" required={needed} {...field("weightKg")} />
          <Checkbox
            name="uprightOnly"
            label="Keep upright (never laid on its side)"
            checked={values.uprightOnly}
            onChange={(event) => setValues((v) => ({ ...v, uprightOnly: event.target.checked }))}
          />
        </div>
        <BoxDrawing box={values} label="The carton, drawn to scale" className={styles.boxPreview} />
      </div>
    </fieldset>
  );
}

const CUSTOM = "custom";

function shelfValues(source) {
  return {
    choice: source?.presetId ?? (source ? CUSTOM : ""),
    lengthCm: asText(source?.lengthCm),
    widthCm: asText(source?.widthCm),
    heightCm: asText(source?.heightCm),
    maxLoadKg: asText(source?.maxLoadKg),
    clearanceCm: asText(source?.clearanceCm),
  };
}

// The usable space of a storage location. A new location may be left without
// measurements; it is then shown as not physically checked.
export function ShelfFields({ idPrefix, presets, current = null, required = false }) {
  const { ref, values, setValues, field } = useFields(shelfValues(current));
  const preset = presets.find((p) => p.id === values.choice);
  const differs = preset && ["lengthCm", "widthCm", "heightCm", "maxLoadKg", "clearanceCm"].some((key) => values[key] !== asText(preset[key]));
  const isMeasured = values.choice !== "";

  function choose(event) {
    const { value } = event.target;
    const chosen = presets.find((p) => p.id === value);
    if (chosen) setValues(shelfValues({ ...chosen, presetId: chosen.id }));
    else if (value === CUSTOM) setValues((v) => ({ ...v, choice: CUSTOM, clearanceCm: v.clearanceCm || "0" }));
    else setValues(shelfValues(null));
  }

  return (
    <fieldset ref={ref} className={styles.fieldset}>
      <legend>Physical Storage Specifications</legend>
      <div className={styles.dimensionLayout}>
        <div className={styles.formGrid}>
          <SelectField
            id={`${idPrefix}-preset`}
            name="shelfPresetId"
            label="Storage dimension preset"
            full
            value={values.choice}
            onChange={choose}
            {...(!required ? { placeholder: "No measurements yet" } : !current && { placeholder: "Choose…" })}
            options={[
              // A preset that was deactivated stays selected where it is used.
              ...(current?.presetId && !presets.some((p) => p.id === current.presetId) ? [{ value: current.presetId, label: "Current preset (inactive)" }] : []),
              ...presets.map((p) => ({ value: p.id, label: `${p.name} – ${shelfSummary(p)}` })),
              { value: CUSTOM, label: "Custom Dimensions" },
            ]}
            hint={
              !isMeasured
                ? "Without measurements the app cannot check that cartons fit here."
                : differs
                  ? `Changed from the ${preset.name} preset. The values below are saved for this location.`
                  : "Usable space inside the shelf, not the outside of the rack."
            }
          />
          {isMeasured && (
            <>
              <DimensionInput id={`${idPrefix}-length`} name="usableLengthCm" label="Usable length" required {...field("lengthCm")} />
              <DimensionInput id={`${idPrefix}-width`} name="usableWidthCm" label="Usable width" required {...field("widthCm")} />
              <DimensionInput id={`${idPrefix}-height`} name="usableHeightCm" label="Usable height" required {...field("heightCm")} />
              <DimensionInput id={`${idPrefix}-load`} name="maxLoadKg" label="Maximum load" unit="kg" max={100000} required {...field("maxLoadKg")} />
              <DimensionInput
                id={`${idPrefix}-clearance`}
                name="clearanceCm"
                label="Required clearance"
                min={0}
                max={500}
                hint="Height kept free above the cartons."
                {...field("clearanceCm")}
              />
            </>
          )}
        </div>
        {isMeasured && <BoxDrawing box={values} clearanceCm={values.clearanceCm} label="The usable shelf space, drawn to scale" className={styles.boxPreview} />}
      </div>
    </fieldset>
  );
}

// Name, size and weight or load of a profile or preset, with a live drawing.
// kind: "carton" | "shelf". item: the values to start from.
export function LibraryFields({ idPrefix, kind, item = null, name = "", categories }) {
  const isShelf = kind === "shelf";
  const { ref, values, field } = useFields({
    lengthCm: asText(item?.lengthCm),
    widthCm: asText(item?.widthCm),
    heightCm: asText(item?.heightCm),
    clearanceCm: asText(item?.clearanceCm ?? 0),
  });
  return (
    <div ref={ref} className={styles.dimensionCard}>
      <div className={styles.dimensionLayout}>
        <div className={styles.formGrid}>
          <TextField id={`${idPrefix}-name`} name="name" label="Name" required maxLength={80} defaultValue={name} full />
          <DimensionInput id={`${idPrefix}-length`} name="lengthCm" label="Length" required {...field("lengthCm")} />
          <DimensionInput id={`${idPrefix}-width`} name="widthCm" label="Width" required {...field("widthCm")} />
          <DimensionInput id={`${idPrefix}-height`} name="heightCm" label="Height" required {...field("heightCm")} />
          {isShelf ? (
            <>
              <DimensionInput id={`${idPrefix}-load`} name="maxLoadKg" label="Maximum load" unit="kg" max={100000} required defaultValue={asText(item?.maxLoadKg)} />
              <DimensionInput id={`${idPrefix}-clearance`} name="clearanceCm" label="Required clearance" min={0} max={500} {...field("clearanceCm")} />
            </>
          ) : (
            <DimensionInput id={`${idPrefix}-weight`} name="weightKg" label="Gross weight" unit="kg" min={0.01} step="0.001" required defaultValue={asText(item?.weightKg)} />
          )}
          <SelectField
            id={`${idPrefix}-category`}
            name={isShelf ? "storageCategory" : "packagingCategory"}
            label={isShelf ? "Storage category" : "Packaging category"}
            defaultValue={(isShelf ? item?.storageCategory : item?.packagingCategory) ?? categories[0].value}
            options={categories}
          />
          {!isShelf && <Checkbox name="uprightOnly" label="Keep upright (never laid on its side)" defaultChecked={item?.uprightOnly ?? false} />}
          <TextField id={`${idPrefix}-description`} name="description" label="Description" maxLength={300} defaultValue={item?.description ?? ""} full />
        </div>
        <BoxDrawing box={values} clearanceCm={isShelf ? values.clearanceCm : 0} className={styles.boxPreview} />
      </div>
    </div>
  );
}
