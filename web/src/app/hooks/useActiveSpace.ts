import { useUnread } from "@/components/notifications/unread/useUnread";
import type { Person, Space } from "@/lib/api";
import { type FeatureFlagMap, featureFlagsApi, featureForRoute } from "@/lib/account/feature-flags";
import type { AppRoute } from "@/lib/navigation/route-types";
import { type Dispatch, type SetStateAction, useMemo, useEffect } from "react";

type UseActiveSpaceOptions = {
  me: Person | null;
  route: AppRoute;
  spaces: Space[];
  userFeatures: FeatureFlagMap;
  scopedPilots: string[];
  scopedPilotsLoaded: boolean;
  spaceFeatures: { spaceId: string; map: FeatureFlagMap } | null;
  setSpaceFeatures: Dispatch<SetStateAction<{ spaceId: string; map: FeatureFlagMap } | null>>;
  featuresVersion: number;
  activeSpaceId: string | null;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  unread: ReturnType<typeof useUnread>;
};
export function useActiveSpace({
  me,
  route,
  spaces,
  userFeatures,
  scopedPilots,
  scopedPilotsLoaded,
  spaceFeatures,
  setSpaceFeatures,
  featuresVersion,
  activeSpaceId,
  navigate,
  unread,
}: UseActiveSpaceOptions) {
  const hasUnreadRooms = useMemo(() => {
    for (const s of spaces) {
      if (!s.member || s.archived_at || s.space_id === activeSpaceId) continue;
      if (s.activity_state === "needs_input") return true;
      const r = unread.unreadBySpace[s.space_id];
      if (r && (r.mentions > 0 || (!r.muted && (r.unread > 0 || r.marked_unread)))) {
        return true;
      }
    }
    return false;
  }, [spaces, activeSpaceId, unread.unreadBySpace]);

  useEffect(() => {
    if (!me || !activeSpaceId) {
      setSpaceFeatures(null);
      return;
    }
    let alive = true;
    const targetId = activeSpaceId;
    void featureFlagsApi
      .effective(targetId)
      .then((res) => {
        if (alive) setSpaceFeatures({ spaceId: targetId, map: res.features });
      })
      .catch(() => {
        if (alive) setSpaceFeatures(null);
      });
    return () => {
      alive = false;
    };
  }, [me?.principal_id, activeSpaceId, featuresVersion]);

  const activeSpaceFeatures = useMemo(
    () =>
      activeSpaceId && spaceFeatures?.spaceId === activeSpaceId
        ? { ...userFeatures, ...spaceFeatures.map }
        : userFeatures,
    [activeSpaceId, userFeatures, spaceFeatures],
  );

  useEffect(() => {
    if (!me || !scopedPilotsLoaded) return;
    const required = featureForRoute(route);
    if (required && userFeatures[required] === false && !scopedPilots.includes(required)) {
      const fallback = spaces.find((s) => s.member && !s.archived_at);
      navigate(fallback ? { view: "space", spaceId: fallback.space_id } : { view: "inbox" }, true);
    }
  }, [me, route, userFeatures, scopedPilots, scopedPilotsLoaded, spaces, navigate]);
  return { hasUnreadRooms, activeSpaceFeatures };
}
