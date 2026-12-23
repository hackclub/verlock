import { useCallback, useEffect, useRef, useState } from "react";
import { loginUrl, stopSession } from "../../lib/api";
import { findFastestSandboxRegion } from "../../lib/region";
import { parseStream } from "../../lib/stream";
import { openPlaceholderWindow, showSession } from "./popup";

const UNLOAD_MESSAGE =
  "Your session is currently being created. Since the process has started, the session will be created regardless of whether you stay on this page. Please wait for it to complete.";

export interface SessionControls {
  output: string | null;
  loading: boolean;
  stopping: boolean;
  sandboxName: string | null;
  blockedUrl: string | null;
  start: (repoUrl: string) => Promise<void>;
  stop: () => Promise<void>;
}

export function useSession(): SessionControls {
  const [output, setOutput] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [sandboxName, setSandboxName] = useState<string | null>(null);
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const busy = useRef(false);
  const activeSandbox = useRef<string | null>(null);

  const append = useCallback((text: string) => {
    setOutput((current) => (current ?? "") + text);
  }, []);

  useEffect(() => {
    if (!loading) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = UNLOAD_MESSAGE;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [loading]);

  const start = useCallback(
    async (repoUrl: string) => {
      if (busy.current) return;
      if (activeSandbox.current) {
        append("\nClose your current session before starting another.\n");
        return;
      }

      busy.current = true;
      setLoading(true);
      setOutput("Initializing...\n");
      setBlockedUrl(null);
      let pending = openPlaceholderWindow();

      try {
        setOutput("Checking the fastest sandbox region…\n");
        const region = await findFastestSandboxRegion();
        const query = new URLSearchParams({ repo_url: repoUrl, region });
        const response = await fetch(`/api/v1/getSession?${query}`);

        if (response.status === 401) {
          alert("Session expired. Please login again.");
          location.assign(loginUrl());
          return;
        }
        if (!response.ok || !response.body) {
          throw new Error(`Session request failed (${response.status})`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let fullText = "";
        let opened = false;

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const text = decoder.decode(value, { stream: true });
          fullText += text;
          append(text);

          const parsed = parseStream(fullText);
          if (parsed.sandboxName && parsed.sandboxName !== activeSandbox.current) {
            activeSandbox.current = parsed.sandboxName;
            setSandboxName(parsed.sandboxName);
          }
          if (!opened && parsed.sessionUrl) {
            opened = true;
            if (!showSession(pending, parsed.sessionUrl)) {
              setBlockedUrl(parsed.sessionUrl);
            }
            pending = null;
            busy.current = false;
            setLoading(false);
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        append(`\nError: ${message}`);
      } finally {
        busy.current = false;
        setLoading(false);
        if (pending && !pending.closed) pending.close();
      }
    },
    [append],
  );

  const stop = useCallback(async () => {
    const name = activeSandbox.current;
    if (!name) return;
    setStopping(true);
    try {
      await stopSession(name);
      append("\nSession closed.\n");
      activeSandbox.current = null;
      setSandboxName(null);
      setBlockedUrl(null);
    } catch {
      append("\nCould not close session. Try again.\n");
    } finally {
      setStopping(false);
    }
  }, [append]);

  return { output, loading, stopping, sandboxName, blockedUrl, start, stop };
}
