import { enc, req } from "@/lib/http/request";
import { getCacheEpoch, onClearClientCaches } from "@/lib/http/cache-epoch";
import type { ArtifactDetail } from "../types/artifacts";

const ARTIFACT_DETAIL_FRESH_MS = 10_000;

const MAX_ARTIFACT_DETAIL_CACHE = 24;

let artifactDetailGen = 0;

const artifactDetailCache = new Map<string, { data: ArtifactDetail; fetchedAt: number }>();

const inflightArtifactDetail = new Map<string, Promise<ArtifactDetail>>();

onClearClientCaches(() => {
  artifactDetailGen++;
  artifactDetailCache.clear();
  inflightArtifactDetail.clear();
});

export function invalidateArtifactDetail(artifactId?: string): void {
  artifactDetailGen++;
  if (!artifactId) {
    artifactDetailCache.clear();
    inflightArtifactDetail.clear();
    return;
  }
  for (const key of artifactDetailCache.keys()) {
    if (key.endsWith(`:${artifactId}`)) artifactDetailCache.delete(key);
  }
  for (const key of inflightArtifactDetail.keys()) {
    if (key.endsWith(`:${artifactId}`)) inflightArtifactDetail.delete(key);
  }
}

export function isArtifactDetailReady(key: string): boolean {
  const existing = artifactDetailCache.get(key);
  if (existing && Date.now() - existing.fetchedAt < ARTIFACT_DETAIL_FRESH_MS) return true;
  return inflightArtifactDetail.has(key);
}

export async function artifactDetail(
  spaceId: string,
  artifactId: string,
  opts?: { fresh?: boolean },
): Promise<ArtifactDetail> {
  const key = `${spaceId}:${artifactId}`;
  if (!opts?.fresh) {
    const cached = artifactDetailCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < ARTIFACT_DETAIL_FRESH_MS) {
      artifactDetailCache.delete(key);
      artifactDetailCache.set(key, cached);
      return cached.data;
    }
    const inflight = inflightArtifactDetail.get(key);
    if (inflight) return inflight;
  } else {
    artifactDetailGen += 1;
  }
  const ep = getCacheEpoch();
  const gen = artifactDetailGen;
  const job = req<ArtifactDetail>("GET", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}`).then(
    (data) => {
      if (ep === getCacheEpoch() && gen === artifactDetailGen) {
        if (artifactDetailCache.size >= MAX_ARTIFACT_DETAIL_CACHE) {
          const oldest = artifactDetailCache.keys().next().value;
          if (oldest) artifactDetailCache.delete(oldest);
        }
        artifactDetailCache.set(key, { data, fetchedAt: Date.now() });
      }
      return data;
    },
  );
  inflightArtifactDetail.set(key, job);
  void job
    .finally(() => {
      if (inflightArtifactDetail.get(key) === job) inflightArtifactDetail.delete(key);
    })
    .catch(() => undefined);
  return job;
}
