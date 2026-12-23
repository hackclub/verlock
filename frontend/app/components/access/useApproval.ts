import { useCallback, useEffect, useState } from "react";
import { ApiError, getAccessRequest, getAccessState, getPrograms } from "../../lib/api";
import type {
  AccessRequest,
  AccessState,
  MinimalRequest,
  RequestViewer,
} from "../../lib/types";
import { isLoginRedirect } from "./auth";

export const DEFAULT_DURATIONS = [7, 14, 20, 30, 60, 90];
const DEFAULT_DAYS = 20;
const REQUEST_ID = /^req_[0-9a-f]{16}$/;

export type LoadedRequest = AccessRequest | MinimalRequest;

export type Approval =
  | { phase: "loading" }
  | { phase: "failed"; title: string; text: string }
  | {
      phase: "ready";
      request: LoadedRequest;
      viewer: RequestViewer | null;
      isAdmin: boolean;
      durations: number[];
      defaultDays: number;
    };

const failed = (title: string, text: string): Approval => ({ phase: "failed", title, text });

export const hasRequester = (request: LoadedRequest): request is AccessRequest =>
  "requester" in request;

async function viewerAccess(): Promise<AccessState | null> {
  try {
    return await getAccessState();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw error;
    return null;
  }
}

async function loadApproval(id: string | undefined): Promise<Approval> {
  if (!id || !REQUEST_ID.test(id)) {
    return failed("Not found", "This approval link is not valid.");
  }
  try {
    const [me, view] = await Promise.all([viewerAccess(), getAccessRequest(id)]);
    const { viewer, ...request } = view;
    let durations = DEFAULT_DURATIONS;
    let defaultDays = DEFAULT_DAYS;
    try {
      const programs = await getPrograms();
      durations = programs.durations || durations;
      defaultDays = programs.default_days || defaultDays;
    } catch {
      // Defaults apply when program options are unavailable.
    }
    return {
      phase: "ready",
      request,
      viewer: viewer ?? null,
      isAdmin: me?.role === "admin",
      durations,
      defaultDays,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 403) {
        return failed("You can't view this request", "This request isn't addressed to you.");
      }
      if (error.status === 404) return failed("Not found", "This request does not exist.");
    }
    return isLoginRedirect(error)
      ? { phase: "loading" }
      : failed("Something went wrong", error instanceof Error ? error.message : "Please retry.");
  }
}

export function useApproval(id: string | undefined) {
  const [approval, setApproval] = useState<Approval>({ phase: "loading" });

  const load = useCallback(async () => {
    setApproval(await loadApproval(id));
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const decided = useCallback((request: AccessRequest) => {
    setApproval((current) =>
      current.phase === "ready" ? { ...current, request, viewer: null } : current,
    );
  }, []);

  return { approval, reload: load, decided };
}
