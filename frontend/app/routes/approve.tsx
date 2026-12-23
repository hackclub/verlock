import { useParams } from "react-router";
import { AccessShell, Failure } from "../components/access/AccessShell";
import { ApprovalView } from "../components/access/ApprovalView";
import { useApproval } from "../components/access/useApproval";
import type { Route } from "./+types/approve";

export function meta(_: Route.MetaArgs) {
  return [{ title: "Approve access · Verlock" }];
}

export default function Approve() {
  const { id } = useParams();
  const { approval, reload, decided } = useApproval(id);

  return (
    <AccessShell>
      {approval.phase === "loading" && <p className="muted">Loading…</p>}
      {approval.phase === "failed" && <Failure title={approval.title} text={approval.text} />}
      {approval.phase === "ready" && (
        <ApprovalView approval={approval} onDecided={decided} onConflict={reload} />
      )}
    </AccessShell>
  );
}
