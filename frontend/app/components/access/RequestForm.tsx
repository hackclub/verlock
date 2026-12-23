import { useRef, useState, type FormEvent } from "react";
import { createAccessRequest } from "../../lib/api";
import type { AccessState, ProgramOptions } from "../../lib/types";
import { errorText, isLoginRedirect } from "./auth";
import { ProgramCombobox } from "./ProgramCombobox";
import { StatusMessage, type Message } from "./StatusMessage";

const SLACK_ID = /^[UW][A-Z0-9]{5,31}$/;
const NOTE_MAX = 300;

interface Props {
  me: AccessState;
  options: ProgramOptions;
  onSent: () => Promise<void>;
}

export function RequestForm({ me, options, onSent }: Props) {
  const [program, setProgram] = useState("");
  const [sponsor, setSponsor] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const programRef = useRef<HTMLInputElement>(null);

  const invalid = (text: string) => setMessage({ text, error: true });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const chosen = options.programs.find(
      (name) => name.toLowerCase() === program.trim().toLowerCase(),
    );
    if (!chosen) {
      invalid("Pick a YSWS program from the list.");
      programRef.current?.focus();
      return;
    }
    setProgram(chosen);
    const sponsorId = sponsor.trim().toUpperCase();
    setSponsor(sponsorId);
    if (!SLACK_ID.test(sponsorId)) {
      invalid("Enter their Slack member ID: U or W followed by 5–31 letters and digits.");
      return;
    }
    if (sponsorId === me.slack_id) {
      invalid("That is your own Slack ID. Enter the ID of the person approving your request.");
      return;
    }
    setBusy(true);
    setMessage({ text: "Sending…" });
    try {
      await createAccessRequest({
        program: chosen,
        sponsor: sponsorId,
        note: note.trim() || undefined,
      });
      await onSent();
    } catch (error) {
      if (!isLoginRedirect(error)) invalid(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label htmlFor="program">YSWS program</label>
      <ProgramCombobox
        id="program"
        programs={options.programs}
        value={program}
        onChange={setProgram}
        inputRef={programRef}
      />
      <label htmlFor="sponsor">Who will approve this?</label>
      <input
        id="sponsor"
        value={sponsor}
        required
        maxLength={32}
        autoComplete="off"
        spellCheck={false}
        placeholder="Slack member ID, like U0123ABCDEF"
        onChange={(event) => setSponsor(event.target.value.toUpperCase())}
      />
      <label htmlFor="note">Note</label>
      <textarea
        id="note"
        value={note}
        maxLength={NOTE_MAX}
        placeholder="Anything your HQ member should know (optional)"
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="hint">
        {note.length} / {NOTE_MAX}
      </div>
      <button type="submit" disabled={busy}>
        Send request
      </button>
      <StatusMessage message={message} />
    </form>
  );
}
