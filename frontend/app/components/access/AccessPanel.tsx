import { formatDateTime, relativeTime } from "../../lib/format";
import type { AccessState, ProgramOptions } from "../../lib/types";
import { PersonIdentity } from "./PersonIdentity";
import { RequestDetails } from "./RequestDetails";
import { RequestForm } from "./RequestForm";

const HISTORY: Record<string, [string, string]> = {
  rejected: ["Your last request was declined.", "pill bad"],
  expired: ["Your last request timed out without a decision.", "pill bad"],
  cancelled: ["Your last request was cancelled.", "pill"],
};

interface Props {
  me: AccessState;
  options: ProgramOptions | null;
  reload: () => Promise<void>;
}

export function AccessPanel({ me, options, reload }: Props) {
  const hasAccess = Boolean(me.role) && !me.expired;
  const request = me.request;
  const history = request && me.can_request ? HISTORY[request.status] : undefined;

  return (
    <>
      <div className="access-summary">
        <PersonIdentity slackId={me.slack_id} fallback={me.name} extra={me.email} />
      </div>
      {request?.status === "pending" ? (
        <RequestDetails
          request={request}
          hasAccess={hasAccess}
          cooldownUntil={me.cooldown_until}
          onChanged={reload}
        />
      ) : me.can_request && options ? (
        <>
          {history && <p className={history[1]}>{history[0]}</p>}
          <h1>{me.expired ? "Renew access" : "Request access"}</h1>
          <p className="muted">
            {me.expired
              ? "Your access has expired. Ask a Hack Club staff member to renew it."
              : "Verlock is limited to people who review YSWS projects. Ask a Hack Club staff member to vouch for you."}
          </p>
          <RequestForm me={me} options={options} onSent={reload} />
        </>
      ) : request && !hasAccess ? (
        <>
          <RequestDetails
            request={request}
            hasAccess={hasAccess}
            cooldownUntil={me.cooldown_until}
            onChanged={reload}
          />
          {me.reason && request.status !== "approved" && (
            <p className="muted small">{me.reason}</p>
          )}
        </>
      ) : (
        <Blocked me={me} hasAccess={hasAccess} />
      )}
    </>
  );
}

function Blocked({ me, hasAccess }: { me: AccessState; hasAccess: boolean }) {
  if (hasAccess) {
    return (
      <>
        <h1>You already have access</h1>
        {me.expires_at && (
          <p className="muted">Your access runs until {formatDateTime(me.expires_at)}.</p>
        )}
        <a className="btn" href="/">
          Open Verlock
        </a>
      </>
    );
  }
  return (
    <>
      <h1>Request access</h1>
      <p className="muted">{me.reason || "You can't request access right now."}</p>
      {me.cooldown_until && (
        <p className="muted small">You can ask again {relativeTime(me.cooldown_until)}.</p>
      )}
    </>
  );
}
