import { redirect } from "next/navigation";

// Moved: both pharmacies and warehouses manage their staff on one page.
export default function WarehouseStaffPage() {
  redirect("/dashboard/organization/members");
}
