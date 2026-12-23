import { useEffect, useRef, useState, type FormEvent } from "react";
import { OutputLog } from "./OutputLog";
import { PopupWarning } from "./PopupWarning";
import { useSession } from "./useSession";

export function SessionPanel({ initialRepo }: { initialRepo: string | null }) {
  const session = useSession();
  const [repoUrl, setRepoUrl] = useState(initialRepo ?? "");
  const autoStarted = useRef(false);

  useEffect(() => {
    if (!initialRepo || autoStarted.current) return;
    autoStarted.current = true;
    void session.start(initialRepo);
  }, [initialRepo, session.start]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void session.start(repoUrl);
  };

  return (
    <div className="home-card">
      <h1>Verlock</h1>
      <p>Enter a GitHub repository URL to start a review session.</p>
      <form onSubmit={onSubmit}>
        <input
          type="text"
          value={repoUrl}
          onChange={(event) => setRepoUrl(event.target.value)}
          placeholder="https://github.com/owner/repo"
          required
        />
        <button type="submit">Start Session</button>
      </form>
      {session.blockedUrl && <PopupWarning url={session.blockedUrl} />}
      <p>Sessions open an isolated desktop and expire after one hour.</p>
      {session.sandboxName && (
        <button type="button" disabled={session.stopping} onClick={session.stop}>
          Close Session
        </button>
      )}
      {session.output !== null && <OutputLog text={session.output} />}
    </div>
  );
}
