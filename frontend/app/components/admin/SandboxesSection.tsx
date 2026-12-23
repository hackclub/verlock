import { useCallback } from "react";
import { listSandboxes } from "../../lib/api";
import { Identity } from "./Identity";
import { Section, StatusMessage } from "./Section";
import { usePanel } from "./use-panel";

const GITHUB_PREFIX = "https://github.com/";

export function SandboxesSection() {
  const fetcher = useCallback(listSandboxes, []);
  const panel = usePanel(fetcher, "Loading running sandboxes…");
  const sandboxes = panel.data ?? [];

  return (
    <Section
      id="sandboxes"
      title="Running sandboxes"
      count={panel.data ? sandboxes.length : undefined}
      actions={
        <button className="secondary" type="button" disabled={panel.busy} onClick={panel.load}>
          Refresh sandboxes
        </button>
      }
    >
      <StatusMessage message={panel.message} />
      <div aria-live="polite">
        {panel.data && sandboxes.length === 0 && <p className="empty">No running sandboxes.</p>}
        {sandboxes.map((sandbox) => (
          <article className="sandbox" key={sandbox.name}>
            <div className="workspace">
              <strong>{sandbox.name}</strong>
              {sandbox.repo_url && (
                <a href={sandbox.repo_url} target="_blank" rel="noopener noreferrer">
                  {sandbox.repo_url.replace(GITHUB_PREFIX, "")}
                </a>
              )}
              {sandbox.owner ? (
                <Identity slackId={sandbox.owner} compact />
              ) : (
                <small>Owner: Not recorded</small>
              )}
            </div>
            <dl>
              <dt>Started</dt>
              <dd>{sandbox.created}</dd>
            </dl>
            <dl>
              <dt>Expires</dt>
              <dd>{sandbox.expires}</dd>
            </dl>
            <dl>
              <dt>Resources</dt>
              <dd>{`${sandbox.vcpus} vCPU · ${sandbox.memory} · ${sandbox.region}`}</dd>
            </dl>
          </article>
        ))}
      </div>
    </Section>
  );
}
