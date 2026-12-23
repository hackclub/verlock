import type { CachetProfile } from "./types";

export type CachetResult = CachetProfile | { missing: true } | null;

const cache = new Map<string, Promise<CachetResult>>();

export function lookupProfile(slackId: string): Promise<CachetResult> {
  let pending = cache.get(slackId);
  if (!pending) {
    pending = fetch(
      `https://cachet.hackclub.com/users/${encodeURIComponent(slackId)}`,
    )
      .then((response) => {
        if (!response.ok) throw new Error("lookup failed");
        return response.json() as Promise<CachetProfile>;
      })
      .then((profile): CachetResult =>
        profile.type === "user" ? profile : { missing: true },
      )
      .catch(() => {
        cache.delete(slackId);
        return null;
      });
    cache.set(slackId, pending);
  }
  return pending;
}

export const isMissing = (result: CachetResult): result is { missing: true } =>
  result !== null && "missing" in result;

export const safeImageUrl = (url: string | undefined) =>
  url && /^https:\/\//.test(url) ? url : undefined;

export const slackProfileUrl = (slackId: string) =>
  `https://hackclub.slack.com/team/${encodeURIComponent(slackId)}`;
