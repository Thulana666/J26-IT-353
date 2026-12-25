"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { UserMinus } from "lucide-react";
import { removeMemberAction } from "@/app/dashboard/organization/actions";
import { useConfirm } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";

// Removes a member from the manager's organization after a confirmation.
// The database function checks that the caller manages the organization.
export function RemoveMemberButton({ membershipId, name, isDriver = false }) {
  const [confirm, confirmDialog] = useConfirm();
  const [pending, startTransition] = useTransition();

  async function handleClick() {
    const message = isDriver
      ? `${name} will lose access to the Driver portal at once and is unlinked from your driver records. You can add them again later.`
      : `${name} will lose access to your organization at once. You can add them again later with their email.`;
    const ok = await confirm(message, { title: "Remove this member?", confirmLabel: "Remove", destructive: true });
    if (!ok) return;
    startTransition(async () => {
      const result = await removeMemberAction(membershipId);
      if (result.ok) toast.success(result.message);
      else toast.error(result.error);
    });
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={handleClick} disabled={pending} className="text-destructive">
        <UserMinus aria-hidden="true" />
        {pending ? "Removing…" : "Remove"}
      </Button>
      {confirmDialog}
    </>
  );
}
