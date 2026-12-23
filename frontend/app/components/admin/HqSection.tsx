import { useCallback, useState, type FormEvent } from "react";
import { addHqMember, getHq, removeHqMember } from "../../lib/api";
import { formatDate } from "../../lib/format";
import { Identity } from "./Identity";
import { Section, StatusMessage } from "./Section";
import { usePanel } from "./use-panel";

export const SLACK_ID_PATTERN = "[UW][A-Z0-9]{5,31}";

export function HqSection() {
  const fetcher = useCallback(getHq, []);
  const panel = usePanel(fetcher, "Loading…");
  const [slackId, setSlackId] = useState("");
  const members = panel.data?.members ?? [];
  const listed = new Set(members.map((member) => member.slack_id));
  const seen = Object.entries(panel.data?.seen ?? {})
    .filter(([id]) => !listed.has(id))
    .sort((a, b) => String(b[1]).localeCompare(String(a[1])));

  const add = async (id: string) => {
    const ok = await panel.mutate(() => addHqMember(id), "HQ member added.");
    if (ok) setSlackId("");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void add(slackId.trim());
  };

  const remove = (id: string) => {
    if (confirm(`Remove ${id} from HQ members?`)) {
      void panel.mutate(() => removeHqMember(id), "HQ member removed.");
    }
  };

  return (
    <Section
      id="hq"
      title="HQ members"
      count={panel.data ? members.length : undefined}
      actions={
        <button className="secondary" type="button" disabled={panel.busy} onClick={panel.load}>
          Refresh
        </button>
      }
    >
      <p className="muted">
        Hack Club staff who can approve requests. Anyone who logs in with a verified
        @hackclub.com email also counts.
      </p>
      <form className="admin-form add-inline" onSubmit={submit}>
        <div>
          <label htmlFor="hq-slack-id">Slack member ID</label>
          <input
            id="hq-slack-id"
            placeholder="U123456789"
            pattern={SLACK_ID_PATTERN}
            required
            autoComplete="off"
            value={slackId}
            disabled={panel.busy}
            onChange={(event) => setSlackId(event.target.value)}
          />
        </div>
        <button type="submit" disabled={panel.busy}>
          Add HQ member
        </button>
      </form>
      <StatusMessage message={panel.message} />
      <ul className="people">
        {panel.data && members.length === 0 && (
          <li className="empty">No HQ members on the list.</li>
        )}
        {members.map((member) => (
          <li className="person" key={member.slack_id}>
            <Identity slackId={member.slack_id}>
              {member.added_by && (
                <small>
                  Added by {member.added_by}
                  {member.added_at && ` · ${formatDate(member.added_at)}`}
                </small>
              )}
            </Identity>
            <div className="person-actions">
              <button
                className="danger"
                type="button"
                disabled={panel.busy}
                aria-label={`Remove ${member.slack_id} from HQ`}
                onClick={() => remove(member.slack_id)}
              >
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>
      {seen.length > 0 && (
        <div className="hq-seen">
          <strong>Seen logging in with a @hackclub.com email</strong>
          <p className="muted small">
            These people count as HQ while they stay verified. Add them to pin them to the
            list.
          </p>
          {seen.map(([id, when]) => (
            <div className="person" key={id}>
              <Identity slackId={id}>
                <small>Last seen {formatDate(when)}</small>
              </Identity>
              <button
                className="secondary"
                type="button"
                disabled={panel.busy}
                onClick={() => void add(id)}
              >
                Add to list
              </button>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
