import { redirect } from "next/navigation";

// Events moved into News and sources (the "Events" view). Old links keep working.
export default async function EventsRedirect({ searchParams }) {
  const { show, page } = await searchParams;
  const query = new URLSearchParams({ view: "events" });
  if (typeof show === "string") query.set("show", show);
  if (typeof page === "string") query.set("page", page);
  redirect(`/dashboard/medicine-impact/news?${query}`);
}
