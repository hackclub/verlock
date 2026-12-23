import type { ReactNode } from "react";
import type { PanelMessage } from "./use-panel";

interface Props {
  id: string;
  title: string;
  count?: number;
  actions: ReactNode;
  children: ReactNode;
}

export function Section({ id, title, count, actions, children }: Props) {
  return (
    <section className="card admin-section" aria-labelledby={`${id}-heading`}>
      <div className="section-heading">
        <h2 id={`${id}-heading`}>
          {title}
          {count !== undefined && <span className="count">({count})</span>}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function StatusMessage({ message }: { message: PanelMessage }) {
  return (
    <p className={message.error ? "message error" : "message"} role="status">
      {message.text}
    </p>
  );
}
