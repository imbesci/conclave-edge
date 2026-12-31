import type { Dispatch, SetStateAction } from "react";
import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import type { ActiveArtifact, OpenArtifact } from "@/components/space/room/room-types";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import type { usePanelState } from "./usePanelState";
import type { useRoomLoading } from "./useRoomLoading";

export type ArtifactRouteChange = (
  artifactId: string | undefined,
  page?: number | null,
  highlight?: string | null,
  opts?: { confirmed?: boolean },
) => void;

type UseOpenArtifactOptions = {
  panels: ReturnType<typeof usePanelState>;
  roomLoading: ReturnType<typeof useRoomLoading>;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  onArtifactRouteChange: ArtifactRouteChange | undefined;
};

export function useOpenArtifact({
  panels,
  roomLoading,
  setMobileAsideOpen,
  onArtifactRouteChange,
}: UseOpenArtifactOptions): OpenArtifact {
  const {
    setThreadRoot,
    setFocusThreadReplyId,
    setCitationTarget,
    setProofTarget,
    returnThreadRef,
    citationSeqRef,
  } = panels;
  const { activeArtifact, setActiveArtifact, setShareMessage } = roomLoading;

  return (id, page, highlight, ord, opts) => {
    const wanted: ActiveArtifact = {
      id,
      page: page ?? null,
      ord: ord ?? null,
      highlight: highlight ?? null,
      anchor: opts?.anchor ?? null,
    };
    if (isSamePlace(activeArtifact, wanted) && !wanted.highlight && !wanted.anchor) {
      if (!opts?.confirmed) closeEvidencePanel();
      return;
    }
    const show = () => {
      citationSeqRef.current++;
      closeEvidencePanel({ force: true });
      setCitationTarget(null);
      setProofTarget(null);
      setShareMessage(null);
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
      returnThreadRef.current = opts?.fromThread ?? null;
      setActiveArtifact((prev) => ({ ...wanted, jump: (prev?.jump ?? 0) + 1 }));
      onArtifactRouteChange?.(id, wanted.page, wanted.highlight, { confirmed: true });
    };
    if (opts?.confirmed) show();
    else ifDiscardable(show);
  };
}

function isSamePlace(open: ActiveArtifact | null, wanted: ActiveArtifact) {
  return (
    open !== null &&
    open.id === wanted.id &&
    (open.page ?? null) === wanted.page &&
    (open.highlight ?? null) === wanted.highlight &&
    (open.ord ?? null) === wanted.ord &&
    JSON.stringify(open.anchor ?? null) === JSON.stringify(wanted.anchor)
  );
}
