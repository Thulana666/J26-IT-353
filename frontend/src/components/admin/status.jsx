import { StatusBadge } from "@/components/app/status-badge";

// Badge for a status from one of the maps in lib/admin.js.
export function MappedStatus({ map, status }) {
  const [label, tone] = map[status] ?? [status ?? "Unknown", "neutral"];
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}
