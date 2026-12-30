import { redirect } from "next/navigation";

// Articles and sources moved into News and sources (the "All collected" view).
export default async function ArticlesRedirect({ searchParams }) {
  const { page } = await searchParams;
  const query = new URLSearchParams({ view: "collected" });
  if (typeof page === "string") query.set("page", page);
  redirect(`/dashboard/medicine-impact/news?${query}`);
}
