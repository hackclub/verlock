const SANDBOX_LINE = /^\[\*\] Sandbox: (airlock-[a-f0-9]{32})\n/m;
const SESSION_LINE =
  /^\[SUCCESS\] Session: (https:\/\/[A-Za-z0-9-]+\.vercel\.run\/launch\/[A-Za-z0-9_-]+)\n/m;

export interface StreamState {
  sandboxName: string | null;
  sessionUrl: string | null;
}

export function parseStream(text: string): StreamState {
  return {
    sandboxName: SANDBOX_LINE.exec(text)?.[1] ?? null,
    sessionUrl: SESSION_LINE.exec(text)?.[1] ?? null,
  };
}
