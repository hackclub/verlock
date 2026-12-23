import { useEffect, useState } from "react";
import { lookupProfile, type CachetResult } from "../../lib/cachet";

export function useProfile(slackId: string) {
  const [profile, setProfile] = useState<CachetResult>(null);

  useEffect(() => {
    let current = true;
    setProfile(null);
    lookupProfile(slackId).then((result) => {
      if (current) setProfile(result);
    });
    return () => {
      current = false;
    };
  }, [slackId]);

  return profile;
}
