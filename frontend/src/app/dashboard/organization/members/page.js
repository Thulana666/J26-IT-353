import { addMemberAction, updateMemberAction } from "@/app/dashboard/organization/actions";
import { PageHeader } from "@/components/dashboard/page-header";
import { ActionForm } from "@/components/warehouse/action-form";
import { SelectField, TextField } from "@/components/warehouse/fields";
import { MappedStatus } from "@/components/admin/status";
import { RemoveMemberButton } from "@/components/organization/remove-member-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { organizationTypeLabel, roleLabel } from "@/lib/access";
import { MEMBER_STATUS, formatDate } from "@/lib/admin";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Staff | PharmaTwin",
};

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
];

// The organization's staff, for its admins (pharmacy or warehouse): add an
// account that signed up with "Create a staff account", change roles, suspend,
// and remove people. Removed people are listed apart; adding the same email
// again restores them. Row level security returns an organization's staff only
// to its own admins.
export default async function MembersPage() {
  const { user, access } = await requireUser();
  const organization = access.organization;

  if (!access.membership?.isManager) {
    return (
      <>
        <PageHeader title="Staff" mock={false} />
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">Only your organization&apos;s admins can manage staff.</CardContent>
        </Card>
      </>
    );
  }

  const supabase = await createClient();
  const [{ data: members, error }, { data: roles }] = await Promise.all([
    supabase
      .from("organization_memberships")
      .select("id, user_id, role, status, created_at, profile:profiles(full_name, email)")
      .eq("organization_id", organization.id)
      .order("created_at"),
    supabase.from("organization_roles").select("role").eq("organization_type", organization.type).order("sort_order"),
  ]);
  const roleOptions = (roles ?? []).map((r) => ({ value: r.role, label: roleLabel(r.role) }));
  const current = (members ?? []).filter((m) => m.status !== "deactivated");
  const removed = (members ?? []).filter((m) => m.status === "deactivated");
  const nameOf = (m) => m.profile?.full_name || m.profile?.email || "This person";

  return (
    <>
      <PageHeader
        title="Staff"
        description={`People who work in ${organization.name} (${organizationTypeLabel(organization.type)}) and what they may do.`}
        mock={false}
      />
      <Card>
        <CardHeader>
          <CardTitle>Add someone</CardTitle>
          <CardDescription>
            The person first creates an account on the sign-up page with &ldquo;Create a staff account&rdquo;. Then add them here
            with the email they used.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={addMemberAction} submitLabel="Add to staff" pendingLabel="Adding…">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <TextField id="member-email" name="email" label="Email" type="email" autoComplete="off" required />
              <SelectField id="member-role" name="role" label="Role" options={roleOptions} placeholder="Choose a role" required />
            </div>
          </ActionForm>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Current staff</CardTitle>
          <CardDescription>
            Change a person&apos;s role or suspend them for a while. Remove ends their access; you cannot change your own access.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="text-sm text-destructive">Staff could not be loaded: {error.message}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Access</TableHead>
                  <TableHead>Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {current.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <div className="font-medium">{m.profile?.full_name || m.profile?.email}</div>
                      <div className="text-xs text-muted-foreground">
                        {m.profile?.email} · since {formatDate(m.created_at)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div>{roleLabel(m.role)}</div>
                      <MappedStatus map={MEMBER_STATUS} status={m.status} />
                    </TableCell>
                    <TableCell>
                      {m.user_id === user.id ? (
                        <span className="text-xs text-muted-foreground">Your own access</span>
                      ) : (
                        <div className="grid gap-2">
                          <ActionForm action={updateMemberAction} submitLabel="Save" variant="outline" resetOnSuccess={false}>
                            <input type="hidden" name="membershipId" value={m.id} />
                            <div className="grid gap-3.5 sm:grid-cols-2">
                              <SelectField id={`role-${m.id}`} name="role" label="Role" options={roleOptions} defaultValue={m.role} />
                              <SelectField id={`status-${m.id}`} name="status" label="Status" options={STATUS_OPTIONS} defaultValue={m.status} />
                            </div>
                          </ActionForm>
                          <div className="flex justify-end">
                            <RemoveMemberButton membershipId={m.id} name={nameOf(m)} isDriver={m.role === "delivery_operator"} />
                          </div>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      {removed.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Removed</CardTitle>
            <CardDescription>They have no access. To bring someone back, add them again above with the same email.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Last role</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {removed.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <div className="font-medium">{nameOf(m)}</div>
                      <div className="text-xs text-muted-foreground">{m.profile?.email}</div>
                    </TableCell>
                    <TableCell>{roleLabel(m.role)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </>
  );
}
