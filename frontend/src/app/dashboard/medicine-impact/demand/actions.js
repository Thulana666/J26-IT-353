"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { viewFor } from "@/lib/forecast-view";
import { createClient } from "@/lib/supabase/server";

// Server actions for the forecasting backend. The API key stays on the server,
// and every action checks here who may ask (the backend trusts the key).

const UUID = /^[0-9a-f-]{36}$/i;

async function callBackend(path, init = {}, timeoutMs = 15_000) {
  const backendUrl = process.env.BACKEND_URL?.replace(/\/$/, "");
  const key = process.env.INGESTION_API_KEY;
  if (!backendUrl || !key) {
    return { ok: false, error: "BACKEND_URL and INGESTION_API_KEY must be set in frontend/.env.local." };
  }
  let response;
  try {
    response = await fetch(`${backendUrl}${path}`, {
      ...init,
      headers: { "x-ingestion-key": key, "content-type": "application/json" },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { ok: false, error: `Could not reach the backend at ${backendUrl}. Start it with "cd backend && npm run dev".` };
  }
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body, error: response.ok ? null : body.error || `HTTP ${response.status}` };
}

async function requireAdmin() {
  const { user, profile } = await requireUser();
  if (profile?.role !== "main_admin" || profile?.status !== "active") return null;
  return user;
}

// Generates a new forecast run (a new version; earlier runs are kept).
export async function runForecast() {
  const user = await requireAdmin();
  if (!user) return { ok: false, error: "Only the platform admin can run forecasts." };
  const result = await callBackend("/api/forecasting/run", { method: "POST", body: { horizonDays: 30, triggeredBy: user.id } }, 180_000);
  if (!result.ok) return { ok: false, error: result.error };
  revalidatePath("/dashboard/medicine-impact", "layout");
  return { ok: true, run: result.body };
}

// Model and recent runs, for the admin's system section.
export async function getForecastSystem() {
  if (!(await requireAdmin())) return { ok: false, error: "Only the platform admin can see the forecasting system." };
  const result = await callBackend("/api/forecasting/status");
  return result.ok ? { ok: true, ...result.body } : { ok: false, error: result.error };
}

// Units actually sold before the forecast starts. Admins may ask for any
// series; pharmacy members only for their own organization's pharmacy, checked
// against the database with their own session. Warehouses get none.
export async function getObserved({ runId, pharmacyId, medicineId, days = 56 }) {
  if (!UUID.test(runId ?? "") || (pharmacyId && !UUID.test(pharmacyId)) || (medicineId && !UUID.test(medicineId))) {
    return { ok: false, error: "Invalid forecast series." };
  }
  const { access } = await requireUser();
  const view = viewFor(access);
  if (view === "pharmacy") {
    if (!pharmacyId) return { ok: false, error: "Choose a pharmacy." };
    const supabase = await createClient();
    const { data } = await supabase.from("pharmacies").select("organization_id").eq("id", pharmacyId).maybeSingle();
    if (!data || data.organization_id !== access.organization.id) return { ok: false, error: "Sales of this pharmacy are not shared with you." };
  } else if (view !== "admin") {
    return { ok: false, error: "Pharmacy sales are shown to that pharmacy only." };
  }
  const query = new URLSearchParams({ days: String(days) });
  if (pharmacyId) query.set("pharmacyId", pharmacyId);
  if (medicineId) query.set("medicineId", medicineId);
  const result = await callBackend(`/api/forecasting/runs/${runId}/observed?${query}`, {}, 60_000);
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, ...result.body };
}

// Demand across all pharmacies, per medicine and district, for warehouses and
// the admin. The backend withholds any figure that would be one pharmacy's own
// (fewer than 2 pharmacies), so only totals and directions reach the page.
export async function getDemandSummary(runId) {
  if (!UUID.test(runId ?? "")) return { ok: false, error: "Invalid forecast run." };
  const { access } = await requireUser();
  const view = viewFor(access);
  if (view !== "warehouse" && view !== "admin") return { ok: false, error: "This summary is for warehouses." };
  const result = await callBackend(`/api/forecasting/runs/${runId}/summary`, {}, 60_000);
  return result.ok ? { ok: true, ...result.body } : { ok: false, error: result.error };
}
