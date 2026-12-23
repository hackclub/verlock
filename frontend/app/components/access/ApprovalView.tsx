import type { AccessRequest } from "../../lib/types";
import { DecisionForm } from "./DecisionForm";
import { PersonIdentity } from "./PersonIdentity";
import { decidedLabel, RequestSummary } from "./RequestSummary";
import { hasRequester, type Approval } from "./useApproval";

type Ready = Extract<Approval, { phase: "ready" }>;

interface Props {
  approval: Ready;
  onDecided: (request: AccessRequest) => void;
  onConflict: () => void;
}

export function ApprovalView({ approval, onDecided, onConflict }: Props) {
  const { request, viewer } = approval;

  if (!hasRequester(request)) {
    const label = request.expired || request.status === "expired" ? "timed out" : request.status;
    return (
      <>
        <h1>Request {label}</h1>
        <p className="muted">{viewer?.reason || "You can't approve this."}</p>
      </>
    );
  }

  const requester = (
    <PersonIdentity slackId={request.requester.slack_id} fallback={request.requester.name} />
  );

  if (request.status === "pending" && viewer?.can_decide) {
    return (
      <>
        <h1>Approve access</h1>
        <p className="muted">Someone is asking you to vouch for them.</p>
        {requester}
        <RequestSummary request={request} />
        <DecisionForm
          requestId={request.id}
          isAdmin={approval.isAdmin}
          durations={approval.durations}
          defaultDays={approval.defaultDays}
          onDecided={onDecided}
          onConflict={onConflict}
        />
      </>
    );
  }

  if (request.status === "pending") {
    const isRequester = Boolean(viewer?.is_requester);
    return (
      <>
        <h1>{isRequester ? "Waiting for approval" : "You can't approve this"}</h1>
        <p className="muted">
          {viewer?.reason ||
            (isRequester
              ? "Someone else has to approve your own request."
              : "Only the person named on this request can approve it.")}
        </p>
        {isRequester ? (
          <div className="btns">
            <a className="btn secondary" href="/request-access">
              Back to your request
            </a>
          </div>
        ) : (
          <>
            {requester}
            <RequestSummary request={request} />
          </>
        )}
      </>
    );
  }

  return (
    <>
      <h1>Request {decidedLabel(request.status).toLowerCase()}</h1>
      {requester}
      <RequestSummary request={request} />
    </>
  );
}
