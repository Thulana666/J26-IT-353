import { redirect } from "next/navigation";
import { BadgeAlertIcon, ClockIcon } from "lucide-react";
import { logout } from "@/app/login/actions";
import { AuthShell } from "@/components/auth/auth-shell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ORGANIZATION_TYPES, STATE_COPY, homeFor, isUsable } from "@/lib/access";
import { requireSignedIn } from "@/lib/auth";

export const metadata = {
  title: "Account status | PharmaTwin",
};

// Shown instead of the workspace while the account or its organization may
// not use PharmaTwin (the proxy sends such accounts here).
export default async function AccountStatusPage() {
  const { user, access } = await requireSignedIn();
  if (isUsable(access)) redirect(homeFor(access));

  const state = access?.state ?? "inactive";
  const copy = STATE_COPY[state] ?? STATE_COPY.inactive;
  const organization = access?.organization;
  const waiting = state === "pending" || state === "no_organization";
  const Icon = waiting ? ClockIcon : BadgeAlertIcon;

  return (
    <AuthShell>
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
            {copy.title}
          </CardTitle>
          <CardDescription>{copy.message}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            {organization && (
              <>
                <dt className="text-muted-foreground">Organization</dt>
                <dd className="font-medium">{organization.name}</dd>
                <dt className="text-muted-foreground">Type</dt>
                <dd>{ORGANIZATION_TYPES[organization.type] ?? organization.type}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Signed in as</dt>
            <dd className="truncate">{access?.email ?? user.email}</dd>
          </dl>
          {organization?.statusReason && !waiting && (
            <Alert variant="destructive">
              <BadgeAlertIcon size={16} aria-hidden="true" className="translate-y-0.5" />
              <AlertTitle>Reason</AlertTitle>
              <AlertDescription>{organization.statusReason}</AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter>
          <form action={logout} className="w-full">
            <Button type="submit" variant="outline" className="w-full">
              Sign out
            </Button>
          </form>
        </CardFooter>
      </Card>
    </AuthShell>
  );
}
