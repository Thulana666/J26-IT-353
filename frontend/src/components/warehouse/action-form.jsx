"use client";

import { startTransition, useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fieldLabel } from "@/lib/warehouse/format";
import { cn } from "@/lib/utils";

// A form bound to a warehouse server action, which returns
// { ok: true, message } or { ok: false, error, fields }.
// Submits through onSubmit (not the form `action` prop) so React does not
// clear the inputs when the backend rejects them; it resets after success.
// Success shows as a toast; errors stay inline next to the fields.
//
// idempotent: sends a clientRequestId that stays the same until the action
// succeeds, so a double click or a retry after a lost response is recorded
// only once by the backend.
export function ActionForm({
  action,
  submitLabel,
  pendingLabel = "Saving…",
  variant,
  className,
  resetOnSuccess = true,
  idempotent = false,
  children,
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const formRef = useRef(null);
  const requestIdRef = useRef(null);

  useEffect(() => {
    if (!state?.ok) return;
    requestIdRef.current = null;
    if (state.message) toast.success(state.message);
    if (resetOnSuccess) formRef.current?.reset();
  }, [state, resetOnSuccess]);

  function handleSubmit(event) {
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    if (idempotent) {
      requestIdRef.current ??= crypto.randomUUID();
      formData.set("clientRequestId", requestIdRef.current);
    }
    startTransition(() => formAction(formData));
  }

  const fieldErrors = Object.entries(state?.fields ?? {});
  return (
    <form ref={formRef} onSubmit={handleSubmit} className={cn("grid gap-3.5", className)}>
      {children}
      {state?.ok === false && (
        <div role="alert" className="rounded-lg border border-destructive/25 bg-destructive/8 px-3 py-2 text-sm text-destructive">
          {state.error}
          {fieldErrors.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {fieldErrors.map(([field, message]) => (
                <li key={field}>
                  {fieldLabel(field)} {message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="submit" variant={variant} disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </Button>
      </div>
    </form>
  );
}
