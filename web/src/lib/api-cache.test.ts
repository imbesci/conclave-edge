import { afterEach, describe, expect, it, vi } from "vitest";

import {
  api,
  clearArtifactBytesCache,
  clearClientCaches,
  invalidateArtifactDetail,
  prefetchArtifactBytes,
} from "./api";

describe("artifact client byte & detail caches", () => {
  afterEach(() => {
    clearClientCaches();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("caches artifact bytes with short TTL, returns isolated copies, and clears on epoch/sign-out", async () => {
    vi.useFakeTimers();
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const fetchMock = vi.fn(async () =>
      new Response(payload, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const first = await api.artifactBytes("art_cache_test_1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(first.bytes)).toEqual(payload);

    // Mutate returned buffer to verify cache isolation (simulating transfer/mutation)
    new Uint8Array(first.bytes)[0] = 99;

    const second = await api.artifactBytes("art_cache_test_1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(second.bytes)).toEqual(payload);

    // Expires after 60s TTL so revoked permissions cannot linger
    vi.advanceTimersByTime(65_000);
    await api.artifactBytes("art_cache_test_1");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Explicit clear on room epoch / eviction works immediately
    clearArtifactBytesCache();
    await api.artifactBytes("art_cache_test_1");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    clearClientCaches();
    await api.artifactBytes("art_cache_test_1");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("prevents in-flight requests from writing back after clearArtifactBytesCache or invalidateArtifactDetail (M2)", async () => {
    let resolveBytes!: (r: Response) => void;
    let resolveDetail!: (r: Response) => void;
    let call = 0;
    const fetchMock = vi.fn((url: string) => {
      call += 1;
      if (url.includes("/content")) {
        if (call === 1) return new Promise<Response>((res) => { resolveBytes = res; });
        return Promise.resolve(new Response(new Uint8Array([9, 9]), { status: 200 }));
      }
      if (call === 2) return new Promise<Response>((res) => { resolveDetail = res; });
      return Promise.resolve(
        new Response(JSON.stringify({ artifact: { artifact_id: "art_m2" }, comments: [{ comment_id: "c2" }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const pBytes = api.artifactBytes("art_m2");
    const pDetail = api.artifactDetail("sp_1", "art_m2");

    // Invalidate while both requests are still in flight
    clearArtifactBytesCache();
    invalidateArtifactDetail("art_m2");

    resolveBytes(new Response(new Uint8Array([1, 1]), { status: 200 }));
    resolveDetail(
      new Response(JSON.stringify({ artifact: { artifact_id: "art_m2" }, comments: [{ comment_id: "c1" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await Promise.all([pBytes, pDetail]);

    // Subsequent loads MUST NOT see the stale pre-invalidation responses
    const freshBytes = await api.artifactBytes("art_m2");
    expect(new Uint8Array(freshBytes.bytes)).toEqual(new Uint8Array([9, 9]));
    const freshDetail = await api.artifactDetail("sp_1", "art_m2");
    expect(freshDetail.comments).toEqual([{ comment_id: "c2" }]);
  });

  it("supports fresh: true bypass for comment refreshes (H1) and handles 404 without unhandled rejection (L3)", async () => {
    let n = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("missing")) {
        return new Response(JSON.stringify({ detail: "not found" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }
      n += 1;
      return new Response(JSON.stringify({ artifact: { artifact_id: "art_h1" }, comments: [{ comment_id: `c${n}` }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const d1 = await api.artifactDetail("sp_1", "art_h1");
    expect(d1.comments).toEqual([{ comment_id: "c1" }]);
    const d2 = await api.artifactDetail("sp_1", "art_h1");
    expect(d2.comments).toEqual([{ comment_id: "c1" }]);
    const d3 = await api.artifactDetail("sp_1", "art_h1", { fresh: true });
    expect(d3.comments).toEqual([{ comment_id: "c2" }]);
    expect(n).toBe(2);

    await expect(api.artifactDetail("sp_1", "missing")).rejects.toThrow("not found");
  });

  it("adopts an in-flight hover prefetch on click instead of aborting or double-fetching (L4)", async () => {
    let resolveFetch!: (r: Response) => void;
    const fetchMock = vi.fn(() => new Promise<Response>((res) => { resolveFetch = res; }));
    vi.stubGlobal("fetch", fetchMock);

    const ctrl = new AbortController();
    prefetchArtifactBytes("art_l4", ctrl.signal);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // User clicks while hover prefetch is in flight -> adopts the same request
    const openPromise = api.artifactBytes("art_l4");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Even if the pointer leaves right after, the adopted fetch is not aborted
    ctrl.abort();
    resolveFetch(new Response(new Uint8Array([7, 8, 9]), { status: 200 }));
    const res = await openPromise;
    expect(new Uint8Array(res.bytes)).toEqual(new Uint8Array([7, 8, 9]));
  });

  it("prevents a late non-fresh artifactDetail response from overwriting a newer fresh response", async () => {
    let resolveStale!: (r: Response) => void;
    let resolveFresh!: (r: Response) => void;
    let call = 0;
    const fetchMock = vi.fn(() => {
      call += 1;
      return new Promise<Response>((res) => {
        if (call === 1) resolveStale = res;
        else resolveFresh = res;
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const pStale = api.artifactDetail("sp_race", "art_race");
    const pFresh = api.artifactDetail("sp_race", "art_race", { fresh: true });
    resolveFresh(
      new Response(JSON.stringify({ artifact: { artifact_id: "art_race" }, comments: [{ comment_id: "new" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const freshRes = await pFresh;
    expect(freshRes.comments).toEqual([{ comment_id: "new" }]);

    // Older non-fresh request arrives AFTER the fresh response -> must NOT clobber the cached fresh result.
    resolveStale(
      new Response(JSON.stringify({ artifact: { artifact_id: "art_race" }, comments: [{ comment_id: "old" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    await pStale;
    const next = await api.artifactDetail("sp_race", "art_race");
    expect(next.comments).toEqual([{ comment_id: "new" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
