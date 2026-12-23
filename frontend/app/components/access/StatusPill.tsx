import type { RequestStatus } from "../../lib/types";

const PILLS: Record<RequestStatus, [string, string]> = {
  pending: ["Waiting for approval", "warn"],
  approved: ["Approved", "ok"],
  rejected: ["Declined", "bad"],
  expired: ["Timed out", "bad"],
  cancelled: ["Cancelled", ""],
};

export function StatusPill({ status }: { status: RequestStatus }) {
  const [label, tone] = PILLS[status] ?? [status, ""];
  return <span className={tone ? `pill ${tone}` : "pill"}>{label}</span>;
}
