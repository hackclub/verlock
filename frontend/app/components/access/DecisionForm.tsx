import { useEffect, useRef, useState } from "react";
import { ApiError, decideAccessRequest } from "../../lib/api";
import type { AccessRequest } from "../../lib/types";
import { errorText, isLoginRedirect } from "./auth";
import { StatusMessage, type Message } from "./StatusMessage";

interface Props {
  requestId: string;
  isAdmin: boolean;
  durations: number[];
  defaultDays: number;
  onDecided: (request: AccessRequest) => void;
  onConflict: () => void;
}

export function DecisionForm({
  requestId,
  isAdmin,
  durations,
  defaultDays,
  onDecided,
  onConflict,
}: Props) {
  const [days, setDays] = useState(String(defaultDays));
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function decide(decision: "approve" | "reject") {
    if (busy) return;
    const grantDays = Number(days);
    if (decision === "approve" && !(grantDays >= 1)) {
      setMessage({ text: "Choose how many days of access to give." });
      return;
    }
    setBusy(true);
    setMessage({ text: "Saving…" });
    const trimmed = reason.trim();
    try {
      const request = await decideAccessRequest(
        requestId,
        decision === "approve"
          ? { decision, days: grantDays }
          : { decision, reason: trimmed || undefined },
      );
      onDecided(request);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && error.reauthUrl) {
        const url = error.reauthUrl;
        setMessage({ text: "Confirm your Hack Club login to continue…" });
        timer.current = setTimeout(() => location.assign(url), 800);
        return;
      }
      if (!isLoginRedirect(error)) setMessage({ text: errorText(error), error: true });
      if (error instanceof ApiError && error.status === 409) {
        timer.current = setTimeout(onConflict, 1500);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <label htmlFor="days">Days of access</label>
      {isAdmin ? (
        <>
          <input
            id="days"
            type="number"
            min={1}
            max={3650}
            step={1}
            list="duration-list"
            value={days}
            onChange={(event) => setDays(event.target.value)}
          />
          <datalist id="duration-list">
            {durations.map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <div className="hint">Admins can enter any number of days.</div>
        </>
      ) : (
        <select id="days" value={days} onChange={(event) => setDays(event.target.value)}>
          {durations.map((value) => (
            <option key={value} value={value}>
              {value} days
            </option>
          ))}
        </select>
      )}
      <label htmlFor="reason">Reason (optional)</label>
      <textarea
        id="reason"
        className="reason"
        value={reason}
        maxLength={200}
        placeholder="Shown to the requester if you decline (optional)"
        onChange={(event) => setReason(event.target.value)}
      />
      <div className="btns">
        <button type="button" disabled={busy} onClick={() => decide("approve")}>
          Approve
        </button>
        <button type="button" className="danger" disabled={busy} onClick={() => decide("reject")}>
          Decline
        </button>
      </div>
      <StatusMessage message={message} />
    </>
  );
}
