import { useCallback, useEffect, useRef, useState } from "react";
import { getAccessState, getPrograms } from "../../lib/api";
import type { AccessState, ProgramOptions } from "../../lib/types";
import { errorText, isLoginRedirect } from "./auth";

const POLL_MS = 15_000;

export function useAccessState() {
  const [state, setState] = useState<AccessState | null>(null);
  const [options, setOptions] = useState<ProgramOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const optionsRef = useRef<ProgramOptions | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const load = useCallback(async () => {
    clearTimeout(timer.current);
    try {
      const next = await getAccessState();
      const pending = next.request?.status === "pending";
      if (next.can_request && !pending && !optionsRef.current) {
        optionsRef.current = await getPrograms();
        setOptions(optionsRef.current);
      }
      setError(null);
      setState(next);
      if (pending) timer.current = setTimeout(load, POLL_MS);
    } catch (failure) {
      if (!isLoginRedirect(failure)) setError(errorText(failure));
    }
  }, []);

  useEffect(() => {
    load();
    const onVisible = () => {
      if (!document.hidden && timer.current) load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  return { state, options, error, reload: load };
}
