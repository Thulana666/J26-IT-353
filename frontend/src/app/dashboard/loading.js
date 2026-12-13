import { PageSkeleton } from "@/components/app/states";

// Shown by Next.js while the dashboard home loads its figures.
export default function DashboardLoading() {
  return <PageSkeleton stats={4} rows={4} />;
}
