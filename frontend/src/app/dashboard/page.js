import { ArrowRightIcon, CalendarDaysIcon, CircleCheckIcon, ShieldCheckIcon } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { dashboardNav } from "@/lib/navigation";
import { NavIcon } from "@/components/dashboard/nav-icon";
import { PageHeader } from "@/components/dashboard/page-header";
import { StatCard } from "@/components/dashboard/stat-card";

export const metadata = {
  title: "Dashboard | PharmaTwin",
};

// System modules shown on the main dashboard (every nav entry except this page).
const modules = dashboardNav.filter((item) => item.href !== "/dashboard");

export default async function DashboardPage() {
  const { user, profile } = await requireUser();
  const displayName = profile?.full_name || user.email;

  return (
    <>
      <PageHeader
        title={`Welcome back, ${displayName}`}
        description="Open a module to continue. Each module covers one part of the pharmaceutical supply chain."
        mock={false}
      />

      <section aria-labelledby="modules-heading" className="space-y-3">
        <h2 id="modules-heading" className="text-sm font-semibold">
          Modules
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {modules.map((module) => (
            <Link
              key={module.href}
              href={module.href}
              className="group flex items-start gap-4 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <NavIcon name={module.icon} className="size-5" />
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex items-center justify-between gap-2 font-medium">
                  {module.title}
                  <ArrowRightIcon
                    className="size-4 text-muted-foreground transition-colors group-hover:text-primary"
                    aria-hidden="true"
                  />
                </span>
                <span className="block text-sm text-muted-foreground">
                  {module.description}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-labelledby="account-heading" className="space-y-3">
        <h2 id="account-heading" className="text-sm font-semibold">
          Your account
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Role" value={<span className="capitalize">{profile?.role ?? "user"}</span>} icon={ShieldCheckIcon} />
          <StatCard label="Status" value={<span className="capitalize">{profile?.status ?? "active"}</span>} icon={CircleCheckIcon} />
          <StatCard
            label="Member since"
            value={profile?.created_at ? formatDate(profile.created_at) : "-"}
            icon={CalendarDaysIcon}
          />
        </div>
      </section>
    </>
  );
}
