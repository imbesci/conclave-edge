import { ApiError, enc } from "@/lib/http/request";
import { getCacheEpoch, onClearClientCaches } from "@/lib/http/cache-epoch";
import { authHeaders } from "@/lib/http/session";

const MAX_ARTIFACT_BYTES_ENTRIES = 16;

const MAX_ARTIFACT_BYTES_TOTAL = 64 * 1024 * 1024;

const MAX_ARTIFACT_SINGLE_CACHE_BYTES = 24 * 1024 * 1024;

const ARTIFACT_BYTES_FRESH_MS = 60_000;

let artifactBytesGen = 0;

const artifactBytesCache = new Map<
  string,
  { bytes: ArrayBuffer; contentType: string; size: number; fetchedAt: number }
>();

let artifactBytesCacheTotal = 0;

type InflightBytesEntry = {
  promise: Promise<{ bytes: ArrayBuffer; contentType: string }>;
  adopted: boolean;
};

const inflightArtifactBytes = new Map<string, InflightBytesEntry>();

onClearClientCaches(() => {
  artifactBytesGen++;
  artifactBytesCache.clear();
  artifactBytesCacheTotal = 0;
  inflightArtifactBytes.clear();
});

export function clearArtifactBytesCache(): void {
  artifactBytesGen++;
  artifactBytesCache.clear();
  artifactBytesCacheTotal = 0;
  inflightArtifactBytes.clear();
}

function storeArtifactBytes(
  artifactId: string,
  entry: { bytes: ArrayBuffer; contentType: string },
  expectedEpoch: number,
  expectedGen: number,
): void {
  if (expectedEpoch !== getCacheEpoch() || expectedGen !== artifactBytesGen) return;
  const size = entry.bytes.byteLength;
  if (size <= 0 || size > MAX_ARTIFACT_SINGLE_CACHE_BYTES) return;
  const prev = artifactBytesCache.get(artifactId);
  if (prev) {
    artifactBytesCacheTotal -= prev.size;
    artifactBytesCache.delete(artifactId);
  }
  while (
    artifactBytesCache.size >= MAX_ARTIFACT_BYTES_ENTRIES ||
    artifactBytesCacheTotal + size > MAX_ARTIFACT_BYTES_TOTAL
  ) {
    const oldestKey = artifactBytesCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = artifactBytesCache.get(oldestKey);
    artifactBytesCache.delete(oldestKey);
    if (oldest) artifactBytesCacheTotal -= oldest.size;
  }
  artifactBytesCache.set(artifactId, {
    bytes: entry.bytes.slice(0),
    contentType: entry.contentType,
    size,
    fetchedAt: Date.now(),
  });
  artifactBytesCacheTotal += size;
}

export function isArtifactBytesReady(artifactId: string): boolean {
  const existing = artifactBytesCache.get(artifactId);
  if (existing && Date.now() - existing.fetchedAt < ARTIFACT_BYTES_FRESH_MS) return true;
  return inflightArtifactBytes.has(artifactId);
}

export async function artifactBytes(
  artifactId: string,
  opts?: { signal?: AbortSignal },
): Promise<{ bytes: ArrayBuffer; contentType: string }> {
  const cached = artifactBytesCache.get(artifactId);
  if (cached) {
    if (Date.now() - cached.fetchedAt < ARTIFACT_BYTES_FRESH_MS) {
      artifactBytesCache.delete(artifactId);
      artifactBytesCache.set(artifactId, cached);
      return { bytes: cached.bytes.slice(0), contentType: cached.contentType };
    }
    artifactBytesCache.delete(artifactId);
    artifactBytesCacheTotal -= cached.size;
  }
  const existing = inflightArtifactBytes.get(artifactId);
  if (existing) {
    if (!opts?.signal) existing.adopted = true;
    const res = await existing.promise;
    return { bytes: res.bytes.slice(0), contentType: res.contentType };
  }
  const ep = getCacheEpoch();
  const gen = artifactBytesGen;
  const ctrl = opts?.signal ? new AbortController() : null;
  const entry: InflightBytesEntry = { promise: null as never, adopted: !opts?.signal };
  const onCallerAbort = () => {
    if (!entry.adopted) ctrl?.abort();
  };
  if (opts?.signal) {
    if (opts.signal.aborted) ctrl?.abort();
    else opts.signal.addEventListener("abort", onCallerAbort, { once: true });
  }
  const job = (async () => {
    const r = await fetch(`/api/artifacts/${enc(artifactId)}/content`, {
      headers: authHeaders(),
      signal: ctrl?.signal,
    });
    if (!r.ok) throw new ApiError(r.status, "You can't open this artifact.");
    const result = {
      bytes: await r.arrayBuffer(),
      contentType: r.headers.get("content-type") ?? "application/octet-stream",
    };
    storeArtifactBytes(artifactId, result, ep, gen);
    return result;
  })();
  entry.promise = job;
  inflightArtifactBytes.set(artifactId, entry);
  try {
    const res = await job;
    return { bytes: res.bytes.slice(0), contentType: res.contentType };
  } finally {
    opts?.signal?.removeEventListener("abort", onCallerAbort);
    if (inflightArtifactBytes.get(artifactId) === entry) {
      inflightArtifactBytes.delete(artifactId);
    }
  }
}
