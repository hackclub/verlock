export const DAY_MS = 86_400_000;

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "";
  const date = new Date(iso);
  return isNaN(date.getTime())
    ? ""
    : date.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return "";
  const date = new Date(iso);
  return isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString([], { dateStyle: "medium" });
}

export function relativeTime(iso: string | null | undefined) {
  if (!iso) return "";
  const ms = new Date(iso).getTime() - Date.now();
  if (isNaN(ms)) return "";
  const minutes = Math.round(Math.abs(ms) / 60000);
  const span =
    minutes < 60
      ? `${minutes} min`
      : minutes < 2880
        ? `${Math.round(minutes / 60)} h`
        : `${Math.round(minutes / 1440)} days`;
  return ms >= 0 ? `in ${span}` : `${span} ago`;
}

export function expiryState(
  expiresAt: string | undefined,
  expired = false,
): "expired" | "soon" | null {
  if (!expiresAt) return expired ? "expired" : null;
  const left = new Date(expiresAt).getTime() - Date.now();
  if (expired || left <= 0) return "expired";
  return left <= 3 * DAY_MS ? "soon" : null;
}

export function dateInputToExpiry(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const iso = value + "T23:59:59Z";
  return isNaN(new Date(iso).getTime()) ? null : iso;
}

export const requestStatusLabel: Record<string, [string, string]> = {
  pending: ["Pending", "warn"],
  approved: ["Approved", "ok"],
  rejected: ["Declined", "bad"],
  expired: ["Timed out", "bad"],
  cancelled: ["Cancelled", ""],
};
