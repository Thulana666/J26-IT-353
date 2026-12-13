import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { selectClass, textareaClass } from "@/components/pharmacy/forms";
import { cn } from "@/lib/utils";

// Labelled form field. `full` spans both columns of a .formGrid.
export function Field({ id, label, hint, full = false, children }) {
  return (
    <div className={cn("grid content-start gap-1.5", full && "col-span-full")}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

export function TextField({ id, name = id, label, hint, full, ...props }) {
  return (
    <Field id={id} label={label} hint={hint} full={full}>
      <Input id={id} name={name} {...props} />
    </Field>
  );
}

// options: [{ value, label }]; `placeholder` adds an empty first option.
export function SelectField({ id, name = id, label, hint, full, options, placeholder, ...props }) {
  return (
    <Field id={id} label={label} hint={hint} full={full}>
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

export function TextAreaField({ id, name = id, label, hint, full = true, ...props }) {
  return (
    <Field id={id} label={label} hint={hint} full={full}>
      <textarea id={id} name={name} className={textareaClass} {...props} />
    </Field>
  );
}
