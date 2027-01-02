import { redirect } from "next/navigation";

// Medicine impact is shown on the Events page, per event and district.
export default function AnalysisRedirect() {
  redirect("/dashboard/medicine-impact");
}
