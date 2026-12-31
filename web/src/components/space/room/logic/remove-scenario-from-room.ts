import { type Artifact, setCachedSpace, api, invalidateSpaceCache } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import { getCacheEpoch } from "@/lib/http/cache-epoch";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";
import type { RefObject } from "react";
import { toast } from "sonner";
import { useRoomState } from "../hooks/useRoomState";
import { markRemovedArtifactsInMessages } from "./mark-removed-artifacts-in-messages";

type RemoveScenarioFromRoomOptions = {
  spaceId: string;
  room: ReturnType<typeof useRoomState>;
  lastSpaceIdRef: RefObject<string>;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  closeArtifactRef: RefObject<() => void>;
  artifact: Artifact;
};

export async function removeScenarioFromRoom({
  spaceId,
  room,
  lastSpaceIdRef,
  activeArtifactRef,
  closeArtifactRef,
  artifact,
}: RemoveScenarioFromRoomOptions): Promise<boolean> {
  const { setMessages, setFiles, filesRef } = room;

  const targetSpaceId = spaceId;
  const ep = getCacheEpoch();
  const seriesKey = artifact.series_id || artifact.artifact_id;
  const removedById = new Map<string, Partial<Artifact>>();
  for (const x of filesRef.current) {
    if ((x.series_id || x.artifact_id) === seriesKey) {
      removedById.set(x.artifact_id, x);
    }
  }
  if (!removedById.has(artifact.artifact_id)) {
    removedById.set(artifact.artifact_id, artifact);
  }
  setFiles((prev) => {
    const optimistic = prev.filter((x) => (x.series_id || x.artifact_id) !== seriesKey);
    setCachedSpace(targetSpaceId, { files: optimistic }, ep);
    return optimistic;
  });
  const finalizeRemoval = (showToast = true) => {
    if (lastSpaceIdRef.current !== targetSpaceId) return;
    if (activeArtifactRef.current && removedById.has(activeArtifactRef.current.id)) {
      closeArtifactRef.current();
    }
    setMessages((prev) => {
      const updated = markRemovedArtifactsInMessages(prev, removedById);
      if (updated !== prev) setCachedSpace(targetSpaceId, { messages: updated }, ep);
      return updated;
    });
    if (showToast) {
      toast.success(`Removed “${artifact.title || artifact.name}” from this room`);
    }
  };
  try {
    await scenariosApi.remove(artifact.artifact_id);
    finalizeRemoval();
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      finalizeRemoval();
      return true;
    }
    void api
      .artifacts(targetSpaceId)
      .then((fresh) => {
        setCachedSpace(targetSpaceId, { files: fresh }, ep);
        if (lastSpaceIdRef.current === targetSpaceId) {
          setFiles(fresh);
          const stillThere = fresh.some((f) => (f.series_id || f.artifact_id) === seriesKey);
          if (!stillThere) finalizeRemoval(false);
        }
      })
      .catch(() => invalidateSpaceCache(targetSpaceId));
    toast.error((err as Error).message || "Could not remove calculator");
  }
  return false;
}
