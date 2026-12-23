import { useState } from "react";
import { cancelAccessRequest, resendAccessRequest } from "../../lib/api";
import { formatDateTime, relativeTime } from "../../lib/format";
import type { AccessRequest } from "../../lib/types";
import { errorText, isLoginRedirect } from "./auth";
import { CopyLink } from "./CopyLink";
import { Fact, Facts } from "./Facts";
import { StatusMessage, type Message } from "./StatusMessage";
import { StatusPill } from "./StatusPill";

const TITLES: Record<string, string> = {
  pending: "Request sent",
  approved: "Access approved",
  rejected: "Request declined",
  expired: "Request timed out",
  cancelled: "Request cancelled",
};

interface Props {
  request: AccessRequest;
  hasAccess: boolean;
  cooldownUntil: string | null;
  onChanged: () => Promise<void>;
}

export function RequestDetails({ request, hasAccess, cooldownUntil, onChanged }: Props) {
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = request.status === "pending";

  async function run(action: typeof resendAccessRequest, done?: string) {
    if (busy) return;
    setBusy(true);
    setMessage({ text: "Working…" });
    try {
      await action(request.id);
      setMessage(done ? { text: done } : null);
      await onChanged();
    } catch (error) {
      if (!isLoginRedirect(error)) setMessage({ text: errorText(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>{TITLES[request.status] ?? "Request cancelled"}</h1>
      <Facts>
        <Fact label="Status">
          <StatusPill status={request.status} />
        </Fact>
        <Fact label="Program">{request.program}</Fact>
        <Fact label="Approver">
          <span className="slack-id">{request.sponsor}</span>
        </Fact>
        <Fact label="Sent">{formatDateTime(request.created_at)}</Fact>
        {pending && (
          <Fact label="Times out">
            {formatDateTime(request.timeout_at)} ({relativeTime(request.timeout_at)})
          </Fact>
        )}
        {request.status === "approved" && request.grant_expires_at && (
          <Fact label="Access until">{formatDateTime(request.grant_expires_at)}</Fact>
        )}
        {request.status === "rejected" && request.reject_reason && (
          <Fact label="Reason">{request.reject_reason}</Fact>
        )}
        {request.note && (
          <Fact label="Note">
            <div className="note">{request.note}</div>
          </Fact>
        )}
      </Facts>
      {pending && (
        <>
          <p className="muted small access-gap">
            Send this link to your approver so they can review your request.
          </p>
          <CopyLink link={request.approve_url || `${location.origin}/approve/${request.id}`} />
          <p className="muted small access-gap">This page updates on its own when they decide.</p>
        </>
      )}
      {request.status === "rejected" && cooldownUntil && (
        <p className="muted small access-gap">You can ask again {relativeTime(cooldownUntil)}.</p>
      )}
      {(pending || (request.status === "approved" && hasAccess)) && (
        <div className="btns">
          {pending && (
            <>
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => run(resendAccessRequest, "Reminder sent.")}
              >
                Send reminder
              </button>
              <button
                type="button"
                className="danger"
                disabled={busy}
                onClick={() => run(cancelAccessRequest)}
              >
                Cancel request
              </button>
            </>
          )}
          {request.status === "approved" && hasAccess && (
            <a className="btn" href="/">
              Open Verlock
            </a>
          )}
        </div>
      )}
      <StatusMessage message={message} />
    </>
  );
}
