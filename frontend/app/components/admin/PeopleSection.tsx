import { useCallback, useEffect, useState, type FormEvent } from "react";
import { addPerson, listPeople, removePerson, updatePerson } from "../../lib/api";
import { dateInputToExpiry, expiryState, formatDateTime } from "../../lib/format";
import type { Person, PersonUpdate, Role } from "../../lib/types";
import { SLACK_ID_PATTERN } from "./HqSection";
import { Identity } from "./Identity";
import { Section, StatusMessage } from "./Section";
import { usePanel } from "./use-panel";

const SLACK_ID = new RegExp(`^${SLACK_ID_PATTERN}$`);
const EXTEND_DAYS = 20;
const PREVIEW_DELAY_MS = 300;

interface Props {
  currentSlackId: string;
  reloadKey: number;
  onAccessChanged: () => void;
}

export function PeopleSection({ currentSlackId, reloadKey, onAccessChanged }: Props) {
  const fetcher = useCallback(listPeople, []);
  const panel = usePanel(fetcher, "Loading people…");
  const people = [...(panel.data ?? [])].sort(
    (a, b) => a.role.localeCompare(b.role) || a.slack_id.localeCompare(b.slack_id),
  );
  const admins = people.filter((person) => person.role === "admin").length;
  const { load } = panel;

  useEffect(() => {
    if (reloadKey > 0) void load();
  }, [reloadKey, load]);

  const change = async (action: () => Promise<unknown>, success: string) => {
    const ok = await panel.mutate(action, success);
    if (ok) onAccessChanged();
    return ok;
  };

  const update = (person: Person, body: PersonUpdate, success: string) =>
    change(() => updatePerson(person.slack_id, body), success);

  const remove = (person: Person) => {
    if (confirm(`Remove access for ${person.slack_id}?`)) {
      void change(() => removePerson(person.slack_id), "Access removed.");
    }
  };

  const setExpiry = (person: Person) => {
    const raw = prompt(
      "Expires on (YYYY-MM-DD). Leave empty for never.",
      person.expires_at ? person.expires_at.slice(0, 10) : "",
    );
    if (raw === null) return;
    const value = raw.trim();
    const expiresAt = value ? dateInputToExpiry(value) : null;
    if (value && !expiresAt) {
      panel.fail("Enter a date as YYYY-MM-DD.");
      return;
    }
    void update(
      person,
      { expires_at: expiresAt },
      expiresAt ? "Expiry updated." : "Access no longer expires.",
    );
  };

  return (
    <Section
      id="people"
      title="People with access"
      count={panel.data ? people.length : undefined}
      actions={
        <button className="secondary" type="button" disabled={panel.busy} onClick={panel.load}>
          Refresh people
        </button>
      }
    >
      <p className="muted">
        Members can start review sessions. Admins also manage access and view running
        sandboxes. Leave Days empty for access that never expires.
      </p>
      <AddPersonForm
        disabled={panel.busy}
        onAdd={(body) => change(() => addPerson(body), "Access added.")}
      />
      <StatusMessage message={panel.message} />
      <ul className="people">
        {panel.data && people.length === 0 && <li className="empty">No people have access.</li>}
        {people.map((person) => (
          <PersonRow
            key={person.slack_id}
            person={person}
            isSelf={person.slack_id === currentSlackId}
            lastAdmin={person.role === "admin" && admins === 1}
            disabled={panel.busy}
            onRole={(role) => void update(person, { role }, "Role updated.")}
            onExtend={() =>
              void update(
                person,
                { extend_days: EXTEND_DAYS },
                `Access extended by ${EXTEND_DAYS} days.`,
              )
            }
            onSetExpiry={() => setExpiry(person)}
            onRemove={() => remove(person)}
          />
        ))}
      </ul>
    </Section>
  );
}

interface RowProps {
  person: Person;
  isSelf: boolean;
  lastAdmin: boolean;
  disabled: boolean;
  onRole: (role: Role) => void;
  onExtend: () => void;
  onSetExpiry: () => void;
  onRemove: () => void;
}

function PersonRow({
  person,
  isSelf,
  lastAdmin,
  disabled,
  onRole,
  onExtend,
  onSetExpiry,
  onRemove,
}: RowProps) {
  const isAdmin = person.role === "admin";
  const state = expiryState(person.expires_at, person.expired);

  return (
    <li className="person">
      <div className="person-details">
        <Identity
          slackId={person.slack_id}
          before={
            <div className="badges">
              <span className="pill">{isAdmin ? "Admin" : "Member"}</span>
              {state === "expired" && <span className="pill bad">Expired</span>}
              {state === "soon" && <span className="pill warn">Expiring soon</span>}
              {person.granted_via === "request" && <span className="pill">Via request</span>}
            </div>
          }
        >
          {!isAdmin && (
            <small>
              {person.expires_at
                ? `Expires ${formatDateTime(person.expires_at)}`
                : "Never expires"}
            </small>
          )}
          {person.program && <small>Program: {person.program}</small>}
          {person.email && <small>{person.email}</small>}
          {isSelf && <small>You</small>}
          {lastAdmin && <small>At least one admin is required.</small>}
        </Identity>
      </div>
      <div className="person-actions">
        {!isAdmin && person.expires_at && (
          <button className="secondary" type="button" disabled={disabled} onClick={onExtend}>
            Extend +{EXTEND_DAYS}d
          </button>
        )}
        {!isAdmin && (
          <button className="secondary" type="button" disabled={disabled} onClick={onSetExpiry}>
            Set expiry
          </button>
        )}
        <select
          aria-label={`Role for ${person.slack_id}`}
          value={person.role}
          disabled={disabled || lastAdmin}
          onChange={(event) => onRole(event.target.value as Role)}
        >
          <option value="member">Member</option>
          <option value="admin">Admin</option>
        </select>
        <button
          className="danger"
          type="button"
          aria-label={`Remove ${person.slack_id}`}
          disabled={disabled || lastAdmin}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>
    </li>
  );
}

interface FormProps {
  disabled: boolean;
  onAdd: (body: { slack_id: string; role: Role; days?: number }) => Promise<boolean>;
}

function AddPersonForm({ disabled, onAdd }: FormProps) {
  const [slackId, setSlackId] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [days, setDays] = useState("");
  const [previewId, setPreviewId] = useState("");
  const trimmed = slackId.trim();

  useEffect(() => {
    setPreviewId("");
    if (!SLACK_ID.test(trimmed)) return;
    const timer = setTimeout(() => setPreviewId(trimmed), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [trimmed]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const count = days.trim();
    const body = {
      slack_id: trimmed,
      role,
      ...(count && role === "member" ? { days: Number(count) } : {}),
    };
    if (await onAdd(body)) {
      setSlackId("");
      setRole("member");
      setDays("");
    }
  };

  return (
    <>
      <form className="admin-form" onSubmit={submit}>
        <div>
          <label htmlFor="slack-id">Slack member ID</label>
          <input
            id="slack-id"
            name="slack_id"
            placeholder="U123456789"
            pattern={SLACK_ID_PATTERN}
            required
            autoComplete="off"
            value={slackId}
            disabled={disabled}
            onChange={(event) => setSlackId(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="new-role">Role</label>
          <select
            id="new-role"
            value={role}
            disabled={disabled}
            onChange={(event) => setRole(event.target.value as Role)}
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div>
          <label htmlFor="new-days">Days</label>
          <input
            id="new-days"
            type="number"
            min={1}
            max={3650}
            placeholder="Never"
            value={days}
            disabled={disabled}
            onChange={(event) => setDays(event.target.value)}
          />
        </div>
        <button type="submit" disabled={disabled}>
          Add person
        </button>
      </form>
      <div className="slack-preview" aria-live="polite">
        {previewId && <Identity slackId={previewId} compact />}
      </div>
    </>
  );
}
