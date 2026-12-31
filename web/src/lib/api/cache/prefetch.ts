import { getCacheEpoch, onClearClientCaches } from "@/lib/http/cache-epoch";
import { isArtifactBytesReady } from "./artifact-bytes";
import { isArtifactDetailReady } from "./artifact-details";
import { getCachedSpace, setCachedSpace } from "./spaces";
import {
  PREFETCH_FRESH_MS,
  isAdminFresh,
  isComplianceFresh,
  isInboxFresh,
  isSkillsFresh,
  setCachedAdmin,
  setCachedCompliance,
  setCachedInbox,
  setCachedSkills,
} from "./views";
import { api } from "../client";

const inflightPrefetch = new Map<string, Promise<void>>();

onClearClientCaches(() => {
  inflightPrefetch.clear();
});

const trackPrefetch = (key: string, fn: (ep: number) => Promise<unknown>) => {
  if (inflightPrefetch.has(key)) return;
  const ep = getCacheEpoch();
  const job = fn(ep).then(
    () => undefined,
    () => undefined,
  );
  inflightPrefetch.set(key, job);
  void job.finally(() => {
    if (inflightPrefetch.get(key) === job) inflightPrefetch.delete(key);
  });
};

export function prefetchArtifactDetail(spaceId: string, artifactId: string): void {
  if (!spaceId || !artifactId) return;
  const key = `${spaceId}:${artifactId}`;
  if (isArtifactDetailReady(key)) return;
  void api.artifactDetail(spaceId, artifactId).catch(() => undefined);
}

export function prefetchArtifactBytes(artifactId: string, signal?: AbortSignal): void {
  if (!artifactId) return;
  if (isArtifactBytesReady(artifactId)) return;
  void api.artifactBytes(artifactId, { signal }).catch(() => undefined);
}

export function prefetchSpace(spaceId: string): void {
  const existing = spaceId ? getCachedSpace(spaceId) : undefined;
  if (
    !spaceId ||
    (existing?.space && existing?.messages && Date.now() - existing.fetchedAt < PREFETCH_FRESH_MS)
  )
    return;
  trackPrefetch(`space:${spaceId}`, (ep) =>
    Promise.allSettled([
      api.space(spaceId).then((space) => setCachedSpace(spaceId, { space }, ep)),
      api.messages(spaceId).then((messages) => setCachedSpace(spaceId, { messages }, ep)),
      api.spaceTasks(spaceId).then((tasks) => setCachedSpace(spaceId, { tasks }, ep)),
      api.artifacts(spaceId).then((files) => setCachedSpace(spaceId, { files }, ep)),
      api.memories(spaceId).then((memories) => setCachedSpace(spaceId, { memories }, ep)),
    ]),
  );
}

export function prefetchInbox(): void {
  if (isInboxFresh()) return;
  trackPrefetch("view:inbox", (ep) => api.inbox().then((d) => setCachedInbox(d, ep)));
}

export function prefetchSkills(): void {
  if (isSkillsFresh()) return;
  trackPrefetch("view:skills", (ep) => api.skills(undefined, true).then((d) => setCachedSkills(d, ep)));
}

export function prefetchCompliance(): void {
  if (isComplianceFresh()) return;
  trackPrefetch("view:compliance", (ep) =>
    Promise.all([api.wallCrossings(), api.releases()]).then(([wc, rel]) => setCachedCompliance(wc, rel, ep)),
  );
}

export function prefetchAdmin(canPlat: boolean, mayManageKeys: boolean): void {
  if (isAdminFresh()) return;
  trackPrefetch("view:admin", (ep) =>
    Promise.all([
      api.approvalPolicies(),
      api.playbooks(),
      api.schedules(),
      api.divisions(),
      canPlat ? api.platformConfig() : Promise.resolve(undefined),
      canPlat ? api.platformConfigHistory() : Promise.resolve([]),
      canPlat ? api.connectors() : Promise.resolve([]),
      api.channelBindings(),
      api.adminDivisionSpaces(),
      mayManageKeys ? api.providerSecrets() : Promise.resolve(undefined),
    ]).then(
      ([
        policies,
        playbooks,
        schedules,
        divisions,
        platform,
        platformHistory,
        connectors,
        bindings,
        adminDivSpaces,
        secrets,
      ]) =>
        setCachedAdmin(
          {
            policies,
            playbooks,
            schedules,
            divisions,
            platform,
            platformHistory,
            connectors,
            bindings,
            adminDivSpaces,
            secrets,
          },
          ep,
        ),
    ),
  );
}
