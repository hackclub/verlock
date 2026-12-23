import { useCallback, useEffect, useRef, useState } from "react";

export interface PanelMessage {
  text: string;
  error: boolean;
}

const NO_MESSAGE: PanelMessage = { text: "", error: false };

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "The request failed. Please retry.";

export function usePanel<T>(fetcher: () => Promise<T>, loadingText: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<PanelMessage>(NO_MESSAGE);
  const savingRef = useRef(false);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true);
    setMessage({ text: loadingText, error: false });
    try {
      const next = await fetcher();
      if (ticket !== latest.current) return;
      setData(next);
      setMessage(NO_MESSAGE);
    } catch (error) {
      if (ticket === latest.current) {
        setMessage({ text: errorText(error), error: true });
      }
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [fetcher, loadingText]);

  useEffect(() => {
    void load();
  }, [load]);

  const mutate = useCallback(
    async (action: () => Promise<unknown>, success: string) => {
      if (savingRef.current) return false;
      savingRef.current = true;
      setSaving(true);
      setMessage({ text: "Saving…", error: false });
      let ok = false;
      try {
        await action();
        ok = true;
      } catch (error) {
        setMessage({ text: errorText(error), error: true });
      }
      try {
        const next = await fetcher();
        setData(next);
        if (ok) setMessage({ text: success, error: false });
      } catch (error) {
        setMessage({ text: errorText(error), error: true });
        ok = false;
      }
      savingRef.current = false;
      setSaving(false);
      return ok;
    },
    [fetcher],
  );

  const fail = useCallback(
    (text: string) => setMessage({ text, error: true }),
    [],
  );

  return { data, loading, saving, busy: loading || saving, message, load, mutate, fail };
}

export type Panel<T> = ReturnType<typeof usePanel<T>>;
