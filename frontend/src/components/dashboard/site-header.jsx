import { ModeSwitcher } from "@/components/admin/mode-switcher";
import { DashboardBreadcrumb } from "@/components/dashboard/dashboard-breadcrumb";
import { UserMenu } from "@/components/dashboard/user-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

// Top bar: sidebar toggle, breadcrumb, then alerts, theme and account on the
// right. `alerts` is the (streamed) alerts menu, or nothing. The Main Admin
// also gets the mode menu (Platform admin, Pharmacy mode, Warehouse mode).
const PLATFORM_ROLE_LABELS = { main_admin: "Main Admin" };

export function SiteHeader({ profile, access, email, alerts = null }) {
  return (
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4 sm:px-6">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-2 h-4 self-center" />
      <DashboardBreadcrumb />
      <div className="ml-auto flex items-center gap-1">
        {access?.platformRole === "main_admin" && <ModeSwitcher mode={access.workspaceMode ?? "platform"} />}
        {alerts}
        <ThemeToggle />
        <UserMenu
          name={profile?.full_name}
          email={profile?.email ?? email}
          role={
            access?.platformRole && access?.membership
              ? `${PLATFORM_ROLE_LABELS[access.platformRole]} (test ${access.membership.roleLabel})`
              : (access?.membership?.roleLabel ?? PLATFORM_ROLE_LABELS[access?.platformRole] ?? "User")
          }
          organization={access?.organization?.name}
          canManageMembers={Boolean(access?.membership?.isManager)}
        />
      </div>
    </header>
  );
}
