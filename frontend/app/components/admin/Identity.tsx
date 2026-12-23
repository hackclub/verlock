import { useEffect, useState, type ReactNode } from "react";
import {
  isMissing,
  lookupProfile,
  safeImageUrl,
  slackProfileUrl,
  type CachetResult,
} from "../../lib/cachet";

interface Props {
  slackId: string;
  compact?: boolean;
  before?: ReactNode;
  children?: ReactNode;
}

export function Identity({ slackId, compact, before, children }: Props) {
  const [profile, setProfile] = useState<CachetResult>(null);

  useEffect(() => {
    let current = true;
    setProfile(null);
    void lookupProfile(slackId).then((result) => {
      if (current) setProfile(result);
    });
    return () => {
      current = false;
    };
  }, [slackId]);

  const missing = isMissing(profile);
  const user = profile && !missing ? profile : null;
  const displayName = user?.displayName || user?.realName || slackId;
  const image = safeImageUrl(user?.imageUrl);

  return (
    <div className={compact ? "identity compact" : "identity"}>
      <img className="avatar" src={image} alt="" />
      <div className="identity-text">
        {before}
        <strong>
          {user ? (
            <a href={slackProfileUrl(slackId)} target="_blank" rel="noopener noreferrer">
              {displayName}
            </a>
          ) : (
            slackId
          )}
          {user?.realName && user.realName !== user.displayName && (
            <span className="real-name"> ({user.realName})</span>
          )}
        </strong>
        <small className={missing ? "unknown" : undefined}>
          <span className="slack-id">{slackId}</span>
          {missing && " · Not found in Hack Club Slack"}
          {user?.pronouns && ` · ${user.pronouns}`}
        </small>
        {children}
      </div>
    </div>
  );
}
