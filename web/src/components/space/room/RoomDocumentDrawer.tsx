import { type ThreadModelPref, type Message, api } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { lazy, Suspense, type RefObject } from "react";
import { usePanelState } from "./hooks/usePanelState";
import { useRoomState } from "./hooks/useRoomState";

export const ArtifactDrawer = lazy(() =>
  import("../../viewers/artifact/ArtifactDrawer").then((m) => ({ default: m.ArtifactDrawer })),
);
type RoomDocumentDrawerProps = {
  spaceId: string;
  onRefreshSpaces: () => void;
  room: ReturnType<typeof useRoomState>;
  lastSpaceIdRef: RefObject<string>;
  citationTarget: null;
  panels: ReturnType<typeof usePanelState>;
  modelPref: ThreadModelPref;
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  };
  shareMessage: Message | null;
  refreshSpaceData: (sid: string) => Promise<void>;
  liveReviewTick: number;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  returnToThread: () => void;
  closeArtifact: () => void;
  liveThreadRoot: Message | null;
};
export function RoomDocumentDrawer({
  spaceId,
  onRefreshSpaces,
  room,
  lastSpaceIdRef,
  citationTarget,
  panels,
  modelPref,
  activeArtifact,
  shareMessage,
  refreshSpaceData,
  liveReviewTick,
  openArtifact,
  returnToThread,
  closeArtifact,
  liveThreadRoot,
}: RoomDocumentDrawerProps) {
  const { setFiles, filesRef, space } = room;
  const {
    proofTarget,
    lineageReq,
    setLineageReq,
    divergeMessage,
    inviteOpen,
    diffReq,
    setDiffReq,
    setArtifactFull,
    returnThreadRef,
    artifactDrawerRef,
  } = panels;

  return (
    <Suspense fallback={null}>
      <ArtifactDrawer
        ref={artifactDrawerRef}
        spaceId={spaceId}
        artifactId={activeArtifact.id}
        initialPage={activeArtifact.page}
        initialOrd={activeArtifact.ord}
        highlight={activeArtifact.highlight}
        initialFocusAnchor={activeArtifact.anchor}
        jump={activeArtifact.jump}
        initialCommentId={activeArtifact.commentId}
        initialReviewId={activeArtifact.reviewId}
        people={space?.people ?? []}
        modelPref={modelPref}
        liveRefreshTick={liveReviewTick}
        escapeDisabled={Boolean(
          diffReq ||
          lineageReq ||
          inviteOpen ||
          divergeMessage ||
          proofTarget ||
          citationTarget ||
          shareMessage ||
          liveThreadRoot,
        )}
        onClose={() => {
          closeArtifact();
          returnToThread();
        }}
        onSelectArtifact={(id) =>
          openArtifact(id, undefined, undefined, undefined, {
            confirmed: true,
            fromThread: returnThreadRef.current,
          })
        }
        onCompareVersions={({ leftId, rightId }) =>
          setDiffReq({ kind: "artifacts", spaceId, leftId, rightId })
        }
        onShowDiffResult={(result) => setDiffReq({ kind: "inline", result })}
        onRevised={() => {
          void refreshSpaceData(spaceId);
          onRefreshSpaces();
        }}
        onVersionSaved={() => {
          const sid = spaceId;
          void api.artifacts(sid).then((arts) => {
            if (lastSpaceIdRef.current === sid) {
              filesRef.current = arts;
              setFiles(arts);
            }
          });
        }}
        onLineage={(id) => setLineageReq({ artifactId: id })}
        onFullChange={setArtifactFull}
      />
    </Suspense>
  );
}
