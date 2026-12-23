import { useEffect, useRef } from "react";

export function OutputLog({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);

  return (
    <div className="session-output" ref={ref}>
      {text}
    </div>
  );
}
