import type { ReactNode } from "react";
import "../../styles/access.css";

interface Props {
  showHome?: boolean;
  children: ReactNode;
}

export function AccessShell({ showHome = false, children }: Props) {
  return (
    <main className="page narrow">
      <div className="top">
        <strong>Verlock</strong>
        <span>
          {showHome && <a href="/">Open Verlock</a>} <a href="/logout">Log out</a>
        </span>
      </div>
      <div className="card">{children}</div>
    </main>
  );
}

export function Failure({ title, text }: { title: string; text: string }) {
  return (
    <>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
    </>
  );
}
