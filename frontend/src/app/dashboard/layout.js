import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { AlertsBell } from "@/components/app/alerts-bell";
import { AlertsMenuPlaceholder } from "@/components/app/alerts-menu";
import { InspectionBanner } from "@/components/admin/inspection-banner";
import { activeInspection } from "@/lib/access";
import { AppSidebar } from "@/components/dashboard/app-sidebar";
import { SiteHeader } from "@/components/dashboard/site-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";

export const metadata = {
  title: "Dashboard | PharmaTwin",
};

export default async function DashboardLayout({ children }) {
  const { user, profile, access } = await requireUser();
  // Drivers use the Driver Portal (Component 2), not the staff dashboard.
  if (profile?.role === "driver") redirect("/driver/dashboard");
  // Remember whether the sidebar was collapsed (cookie set by SidebarProvider).
  const sidebarOpen = (await cookies()).get("sidebar_state")?.value !== "false";

  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen={sidebarOpen}>
        <AppSidebar role={profile?.status === "active" ? profile.role : null} />
        <SidebarInset>
          <SiteHeader
            profile={profile}
            access={access}
            email={user.email}
            alerts={
              <Suspense fallback={<AlertsMenuPlaceholder />}>
                <AlertsBell role={profile?.status === "active" ? profile.role : null} />
              </Suspense>
            }
          />
          {activeInspection(access) && <InspectionBanner inspection={activeInspection(access)} />}
          <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 p-4 sm:p-6">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}
