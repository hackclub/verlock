import { isMissing, safeImageUrl } from "../../lib/cachet";
import { useProfile } from "./useProfile";

interface Props {
  slackId: string;
  fallback?: string | null;
  extra?: string | null;
}

export function PersonIdentity({ slackId, fallback, extra }: Props) {
  const profile = useProfile(slackId);
  const missing = isMissing(profile);
  const known = profile && !missing ? profile : null;
  const name = known?.displayName || known?.realName || fallback || slackId;

  return (
    <div className="identity">
      <img className="avatar" alt="" src={safeImageUrl(known?.imageUrl)} />
      <div className="identity-text">
        <strong>{name}</strong>
        <small className={missing ? "unknown" : undefined}>
          <span className="slack-id">{slackId}</span>
          {extra ? ` · ${extra}` : ""}
          {missing ? " · Not found in Hack Club Slack" : ""}
        </small>
      </div>
    </div>
  );
}
