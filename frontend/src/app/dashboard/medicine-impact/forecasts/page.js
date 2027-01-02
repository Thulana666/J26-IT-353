import { redirect } from "next/navigation";

// Event forecasts were split: the map and events are on the Events page, the
// forecasts on the Demand page.
export default async function ForecastsRedirect({ searchParams }) {
  const { series } = await searchParams;
  redirect(typeof series === "string" ? `/dashboard/medicine-impact/demand?series=${encodeURIComponent(series)}` : "/dashboard/medicine-impact/demand");
}
