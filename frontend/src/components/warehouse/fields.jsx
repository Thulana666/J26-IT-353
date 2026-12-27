import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { selectClass, textareaClass } from "@/components/pharmacy/forms";
import { cn } from "@/lib/utils";
import styles from "./warehouse.module.css";

// Labelled form field. `full` spans both columns of a .formGrid.
export function Field({ id, label, hint, full = false, className, children }) {
  return (
    <div className={cn("grid content-start gap-1.5", full && "col-span-full", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

export function TextField({ id, name = id, label, hint, full, fieldClassName, ...props }) {
  return (
    <Field id={id} label={label} hint={hint} full={full} className={fieldClassName}>
      <Input id={id} name={name} {...props} />
    </Field>
  );
}

// options: [{ value, label }]; `placeholder` adds an empty first option.
export function SelectField({ id, name = id, label, hint, full, fieldClassName, options, placeholder, ...props }) {
  return (
    <Field id={id} label={label} hint={hint} full={full} className={fieldClassName}>
      <select id={id} name={name} className={selectClass} {...props}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function Checkbox({ name, label, ...props }) {
  return (
    <label className={styles.checkboxRow}>
      <input type="checkbox" name={name} {...props} />
      {label}
    </label>
  );
}

export function TextAreaField({ id, name = id, label, hint, full = true, ...props }) {
  return (
    <Field id={id} label={label} hint={hint} full={full}>
      <textarea id={id} name={name} className={textareaClass} {...props} />
    </Field>
  );
}
