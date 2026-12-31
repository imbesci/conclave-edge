import { clearClientCaches, onClearClientCaches } from "@/lib/http/cache-epoch";
import { epochMatches } from "./views";
import type { Artifact } from "../types/artifacts";
import type { ChannelBinding } from "../types/connectors";
import type { Message } from "../types/messages";
import type { Skill } from "../types/skills";
import type { PresenceViewer, RoomMemory, SpaceDetail, SpaceTaskSummary } from "../types/spaces";

export type SpaceCacheEntry = {
  space?: SpaceDetail;
  messages?: Message[];
  olderCursor?: string | null;
  files?: Artifact[];
  memories?: RoomMemory[];
  tasks?: SpaceTaskSummary[];
  presence?: PresenceViewer[];
  bindings?: ChannelBinding[];
  skills?: Skill[];
  fetchedAt: number;
};

const MAX_SPACE_CACHE = 32;

let cacheOwner: string | null = null;

const spaceCache = new Map<string, SpaceCacheEntry>();

onClearClientCaches(() => {
  cacheOwner = null;
  spaceCache.clear();
});

export function setCacheOwner(principalId: string | null): void {
  if (cacheOwner !== principalId) {
    clearClientCaches();
    cacheOwner = principalId;
  }
}

export const getCachedSpace = (spaceId: string): SpaceCacheEntry | undefined => spaceCache.get(spaceId);

export function setCachedSpace(
  spaceId: string,
  patch: Partial<SpaceCacheEntry>,
  expectedEpoch?: number,
): void {
  if (!epochMatches(expectedEpoch)) return;
  const prev = spaceCache.get(spaceId);
  if (prev) spaceCache.delete(spaceId);
  else if (spaceCache.size >= MAX_SPACE_CACHE) {
    const oldest = spaceCache.keys().next().value;
    if (oldest) spaceCache.delete(oldest);
  }
  spaceCache.set(spaceId, { ...(prev ?? { fetchedAt: 0 }), ...patch, fetchedAt: Date.now() });
}

export const invalidateSpaceCache = (spaceId: string): void => {
  spaceCache.delete(spaceId);
};
