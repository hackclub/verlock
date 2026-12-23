// @ts-expect-error bun:test types are not installed; bun provides it at runtime
import { expect, test } from "bun:test";
import { parseStream } from "./stream";

const NAME = "airlock-" + "a1".repeat(16);
const URL = "https://sb-abc-123.vercel.run/launch/Tok_en-9";

test("parses sandbox name and session url", () => {
  const text = `[*] Sandbox: ${NAME}\n[SUCCESS] Session: ${URL}\n`;
  expect(parseStream(text)).toEqual({ sandboxName: NAME, sessionUrl: URL });
});

test("requires a terminating newline", () => {
  const text = `[*] Sandbox: ${NAME}\n[SUCCESS] Session: ${URL}`;
  expect(parseStream(text)).toEqual({ sandboxName: NAME, sessionUrl: null });
});

test("ignores lines that are not at the start of a line", () => {
  const text = `echo [SUCCESS] Session: ${URL}\n  [*] Sandbox: ${NAME}\n`;
  expect(parseStream(text)).toEqual({ sandboxName: null, sessionUrl: null });
});

test("rejects foreign hosts, http and trailing text", () => {
  const bad = [
    "https://evil.example/launch/tok",
    "http://sb-abc.vercel.run/launch/tok",
    "https://sb-abc.vercel.run.evil.com/launch/tok",
    "https://sb-abc.vercel.run/launch/tok extra",
    "https://sb-abc.vercel.run/other/tok",
  ];
  for (const url of bad) {
    expect(parseStream(`[SUCCESS] Session: ${url}\n`).sessionUrl).toBeNull();
  }
});

test("rejects malformed sandbox names", () => {
  expect(parseStream("[*] Sandbox: airlock-xyz\n").sandboxName).toBeNull();
});

test("works when output arrives in chunks", () => {
  const full = `Cloning...\n[*] Sandbox: ${NAME}\n[SUCCESS] Session: ${URL}\n`;
  let seen = "";
  let last = parseStream("");
  for (const chunk of full.match(/.{1,7}/gs) ?? []) {
    seen += chunk;
    last = parseStream(seen);
  }
  expect(last.sessionUrl).toBe(URL);
});
