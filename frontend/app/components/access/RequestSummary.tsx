import { formatDateTime, relativeTime } from "../../lib/format";
import type { AccessRequest } from "../../lib/types";
import { Fact, Facts } from "./Facts";

const DECIDED_LABELS: Record<string, string> = {
  approved: "Approved",
  rejected: "Declined",
  expired: "Timed out",
  cancelled: "Cancelled",
};

export const decidedLabel = (status: string) => DECIDED_LABELS[status] ?? status;

export function RequestSummary({ request }: { request: AccessRequest }) {
  const decided = request.status !== "pending";
  return (
    <Facts>
      <Fact label="Program">{request.program}</Fact>
      {request.requester?.email && <Fact label="Email">{request.requester.email}</Fact>}
      {request.renewal && <Fact label="Type">Renewal</Fact>}
      <Fact label="Sent">{formatDateTime(request.created_at)}</Fact>
      {!decided && (
        <Fact label="Times out">
          {formatDateTime(request.timeout_at)} ({relativeTime(request.timeout_at)})
        </Fact>
      )}
      {request.note && (
        <Fact label="Note">
          <div className="note">{request.note}</div>
        </Fact>
      )}
      {decided && (
        <>
          <Fact label="Status">{decidedLabel(request.status)}</Fact>
          {request.decided_at && (
            <Fact label="Decided">
              {formatDateTime(request.decided_at)}
              {request.decided_by ? ` by ${request.decided_by}` : ""}
            </Fact>
          )}
          {request.status === "approved" && request.grant_expires_at && (
            <Fact label="Access until">{formatDateTime(request.grant_expires_at)}</Fact>
          )}
          {request.status === "rejected" && request.reject_reason && (
            <Fact label="Reason">{request.reject_reason}</Fact>
          )}
        </>
      )}
    </Facts>
  );
}
