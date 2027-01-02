// Labels and tones for the platform admin's console and the staff page.

export const ORGANIZATION_STATUS = {
  pending: ["Pending approval", "warning"],
  active: ["Active", "success"],
  suspended: ["Suspended", "danger"],
  rejected: ["Rejected", "critical"],
  deactivated: ["Deactivated", "neutral"],
};

export const MEMBER_STATUS = {
  active: ["Active", "success"],
  suspended: ["Suspended", "danger"],
  deactivated: ["Removed", "neutral"],
};

export const SETTING_LABELS = {
  registration_requires_approval: "New organizations need approval",
  inspection_session_minutes: "Inspection session length (minutes)",
};

export const toOptions = (map) => Object.entries(map).map(([value, [label]]) => ({ value, label }));

export function formatDateTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(value) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// Readable names for the platform's audit actions; other modules' actions
// (pharmacy, warehouse, cold chain) are shown as recorded.
export const AUDIT_ACTIONS = {
  "organization.registered": "Organization registered",
  "organization.status_changed": "Organization status changed",
  "organization.merged": "Delivery organization merged into a warehouse",
  "organization.test_created": "Test organization created",
  "workspace_mode.changed": "Platform admin switched mode",
  "member.added": "Staff member added",
  "member.updated": "Staff member changed",
  "member.removed": "Staff member removed",
  "member.readded": "Staff member added again",
  "account.status_changed": "Account status changed",
  "setting.changed": "Platform setting changed",
  "inspection.started": "Inspection started",
  "inspection.ended": "Inspection ended",
  "inspection.expired": "Inspection expired",
  "inspection.replaced": "Inspection replaced by another",
};

export const auditActionLabel = (action) => AUDIT_ACTIONS[action] ?? action.replaceAll("_", " ").replaceAll(".", ": ");

// One line summarising an audit entry's details (status and role changes,
// reasons); empty when there is nothing short to say.
export function auditSummary(details) {
  if (!details || typeof details !== "object") return "";
  const parts = [];
  const from = details.from;
  const to = details.to;
  if (from !== undefined && to !== undefined) {
    if (typeof from === "object" && from && typeof to === "object" && to) {
      for (const key of Object.keys(to)) {
        if (from[key] !== to[key]) parts.push(`${key}: ${from[key]} to ${to[key]}`);
      }
    } else {
      parts.push(`${JSON.stringify(from)} to ${JSON.stringify(to)}`);
    }
  }
  if (details.key) parts.unshift(details.key);
  if (details.role && !to) parts.push(`role: ${details.role}`);
  if (details.reason) parts.push(`reason: ${details.reason}`);
  return parts.join("; ");
}

// Names for a set of user ids, from the profiles the caller may read. The
// platform admin reads only their own, so other people are not in the Map.
export async function actorNames(supabase, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const { data } = await supabase.from("profiles").select("id, full_name, email").in("id", unique);
  return new Map((data ?? []).map((p) => [p.id, p.full_name || p.email]));
}
