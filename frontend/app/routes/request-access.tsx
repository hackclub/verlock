import { AccessPanel } from "../components/access/AccessPanel";
import { AccessShell, Failure } from "../components/access/AccessShell";
import { useAccessState } from "../components/access/useAccessState";
import type { Route } from "./+types/request-access";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Request access · Verlock" }];
}

export default function RequestAccess() {
  const { state, options, error, reload } = useAccessState();
  const hasAccess = Boolean(state?.role) && !state?.expired;

  return (
    <AccessShell showHome={hasAccess}>
      {error ? (
        <Failure title="Something went wrong" text={error} />
      ) : state ? (
        <AccessPanel me={state} options={options} reload={reload} />
      ) : (
        <p className="muted">Loading…</p>
      )}
    </AccessShell>
  );
}
