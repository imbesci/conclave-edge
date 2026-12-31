import {
  type SpaceDetail,
  type LiveUpdate,
  api,
  setCachedSpace,
  clearArtifactBytesCache,
  invalidateArtifactDetail,
} from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import type { RefObject, Dispatch, SetStateAction } from "react";

type ApplySpaceEventOptions = {
  spaceId: string;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  spaceEpochRef: RefObject<number | null>;
  setSpace: Dispatch<SetStateAction<SpaceDetail | undefined>>;
  lastSpaceIdRef: RefObject<string>;
  spaceFetchSeqRef: RefObject<number>;
  u: LiveUpdate;
  ep: number;
  clearRevokedSpace: () => void;
};
export function applySpaceEvent({
  spaceId,
  callbacksRef,
  spaceEpochRef,
  setSpace,
  lastSpaceIdRef,
  spaceFetchSeqRef,
  u,
  ep,
  clearRevokedSpace,
}: ApplySpaceEventOptions) {
  if (u.space_event?.kind === "renamed") {
    const spaceSeq = ++spaceFetchSeqRef.current;
    void api
      .space(spaceId)
      .then((sp) => {
        if (lastSpaceIdRef.current !== spaceId || spaceFetchSeqRef.current !== spaceSeq) return;
        setSpace(sp);
        setCachedSpace(spaceId, { space: sp }, ep);
      })
      .catch(() => undefined);
    callbacksRef.current.onRefreshSpaces();
  }
  const roomChanged =
    u.space_event?.kind === "epoch" ||
    Boolean(
      u.messages?.some(
        (m) => m.kind === "event" && spaceEpochRef.current !== null && m.epoch > spaceEpochRef.current,
      ),
    );
  if (roomChanged) {
    clearArtifactBytesCache();
    invalidateArtifactDetail();
    const spaceSeq = ++spaceFetchSeqRef.current;
    void api
      .space(spaceId)
      .then((sp) => {
        if (lastSpaceIdRef.current !== spaceId || spaceFetchSeqRef.current !== spaceSeq) return;
        setSpace(sp);
        setCachedSpace(spaceId, { space: sp }, ep);
      })
      .catch((err) => {
        if (lastSpaceIdRef.current !== spaceId) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          clearRevokedSpace();
        }
      });
    callbacksRef.current.onRefreshSpaces();
  }
}
