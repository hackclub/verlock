import { useCallback, useState } from "react";
import {
  adminDecideRequest,
  listRequests,
  reassignRequest,
} from "../../lib/api";
import { formatDate, formatDateTime, requestStatusLabel } from "../../lib/format";
import type { AccessRequest, RequestStatus } from "../../lib/types";
import { Identity } from "./Identity";
import { Section, StatusMessage } from "./Section";
import { usePanel } from "./use-panel";

const FILTERS: [RequestStatus | "", string][] = [
  ["pending", "Pending"],
  ["", "All"],
  ["approved", "Approved"],
  ["rejected", "Declined"],
  ["expired", "Timed out"],
  ["cancelled", "Cancelled"],
];

const DEFAULT_DAYS = 20;

interface Props {
  onGranted: () => void;
}

export function RequestsSection({ onGranted }: Props) {
  const [filter, setFilter] = useState<RequestStatus | "">("pending");
  const fetcher = useCallback(async () => (await listRequests(filter)).requests ?? [], [filter]);
  const panel = usePanel(fetcher, "Loading requests…");
  const requests = panel.data ?? [];

  const change = async (action: () => Promise<unknown>, success: string) => {
    await panel.mutate(action, success);
    onGranted();
  };

  return (
    <Section
      id="requests"
      title="Access requests"
      count={panel.data ? requests.length : undefined}
      actions={
        <div className="toolbar">
          <label htmlFor="request-filter" className="muted">
            Show
          </label>
          <select
            id="request-filter"
            aria-label="Filter requests"
            value={filter}
            onChange={(event) => setFilter(event.target.value as RequestStatus | "")}
          >
            {FILTERS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button className="secondary" type="button" disabled={panel.busy} onClick={panel.load}>
            Refresh
          </button>
        </div>
      }
    >
      <p className="muted">
        People asking for access. Admins can decide any request or hand it to another approver.
      </p>
      <StatusMessage message={panel.message} />
      <div aria-live="polite">
        {panel.data && requests.length === 0 && <p className="empty">No requests.</p>}
        {requests.map((request) => (
          <RequestRow
            key={request.id}
            request={request}
            disabled={panel.busy}
            onError={panel.fail}
            onChange={change}
          />
        ))}
      </div>
    </Section>
  );
}

interface RowProps {
  request: AccessRequest;
  disabled: boolean;
  onError: (text: string) => void;
  onChange: (action: () => Promise<unknown>, success: string) => Promise<void>;
}

function RequestRow({ request, disabled, onError, onChange }: RowProps) {
  const [days, setDays] = useState(String(DEFAULT_DAYS));
  const [copied, setCopied] = useState(false);
  const [label, tone] = requestStatusLabel[request.status] ?? [request.status, ""];
  const deliveries = [
    { name: "Approver DM", delivery: request.slack?.sponsor_dm },
    { name: "Requester DM", delivery: request.slack?.requester_dm },
  ]
    .filter(({ delivery }) => delivery)
    .map(({ name, delivery }) => `${name}: ${delivery?.ok ? "sent" : "not sent"}`);

  const approve = () => {
    const count = Number(days);
    if (!Number.isInteger(count) || count < 1 || count > 3650) {
      onError("Days must be 1 to 3650.");
      return;
    }
    void onChange(
      () => adminDecideRequest(request.id, { decision: "approve", days: count }),
      "Request approved.",
    );
  };

  const reject = () => {
    const reason = prompt("Reason for declining (optional)");
    if (reason === null) return;
    void onChange(
      () =>
        adminDecideRequest(request.id, {
          decision: "reject",
          reason: reason.trim() || undefined,
        }),
      "Request declined.",
    );
  };

  const reassign = () => {
    const sponsor = (prompt("Slack member ID of the new approver") || "").trim();
    if (!sponsor) return;
    void onChange(() => reassignRequest(request.id, sponsor), "Approver changed.");
  };

  const copyLink = async () => {
    if (!navigator.clipboard || !window.isSecureContext) return;
    const url = request.approve_url || `${location.origin}/approve/${request.id}`;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const timing =
    request.status === "pending"
      ? `Sent ${formatDateTime(request.created_at)} · times out ${formatDateTime(request.timeout_at)}`
      : `Sent ${formatDateTime(request.created_at)}` +
        (request.decided_at
          ? ` · decided ${formatDateTime(request.decided_at)}` +
            (request.decided_by ? ` by ${request.decided_by}` : "")
          : "");

  return (
    <article className="req">
      <div className="req-head">
        <Identity
          slackId={request.requester.slack_id}
          before={
            <div className="badges">
              <span className={tone ? `pill ${tone}` : "pill"}>{label}</span>
              {request.renewal && <span className="pill">Renewal</span>}
            </div>
          }
        >
          {request.requester.email && <small>{request.requester.email}</small>}
        </Identity>
        <div className="muted small">{timing}</div>
      </div>
      <div className="req-meta">
        <div>Program: {request.program}</div>
        <div>
          Approver: <Identity slackId={request.sponsor} compact />
        </div>
        {request.note && <div className="note">{request.note}</div>}
        {request.status === "approved" && request.grant_expires_at && (
          <div>
            Access until {formatDate(request.grant_expires_at)}
            {request.granted === false && " (grant pending)"}
          </div>
        )}
        {request.status === "rejected" && request.reject_reason && (
          <div>Reason: {request.reject_reason}</div>
        )}
        {deliveries.length > 0 && <div className="muted">{deliveries.join(" · ")}</div>}
      </div>
      {request.status === "pending" && (
        <div className="req-actions">
          <input
            type="number"
            min={1}
            max={3650}
            aria-label="Days of access"
            value={days}
            disabled={disabled}
            onChange={(event) => setDays(event.target.value)}
          />
          <span className="muted">days</span>
          <button type="button" disabled={disabled} onClick={approve}>
            Approve
          </button>
          <button className="danger" type="button" disabled={disabled} onClick={reject}>
            Decline
          </button>
          <button className="secondary" type="button" disabled={disabled} onClick={reassign}>
            Reassign
          </button>
          <button className="secondary" type="button" disabled={disabled} onClick={copyLink}>
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      )}
    </article>
  );
}
