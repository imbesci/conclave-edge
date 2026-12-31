import { useRoomProof } from "./useRoomProof";
import type { ActiveArtifact, OpenArtifact } from "@/components/space/room/room-types";
import { type ProofTarget } from "@/components/verification/proof/ProofContext";
import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import { type Message, api } from "@/lib/api";
import { type CitationTarget, type Located, locateCitation } from "@/lib/citations/cite-locate";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import { type Dispatch, type RefObject, type SetStateAction, useCallback, useEffect, useRef } from "react";
import { useRoomMessaging } from "./useRoomMessaging";
import { usePanelState } from "./usePanelState";
import { useRoomState } from "./useRoomState";

type UseEvidenceOpeningOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  lastSpaceIdRef: RefObject<string>;
  panels: ReturnType<typeof usePanelState>;
  activeArtifact: ActiveArtifact | null;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openArtifact: OpenArtifact;
  closeArtifact: () => void;
  activeArtifactRef: RefObject<ActiveArtifact | null>;
  initialArtifactIdRef: RefObject<string | undefined>;
  closeArtifactRef: RefObject<() => void>;
  closeProof: () => void;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  openDiverge: (m: Message) => void;
  room: ReturnType<typeof useRoomState>;
};
function useProofOpening({
  initialArtifactId,
  activeArtifact,
  setShareMessage,
  closeArtifact,
  activeArtifactRef,
  initialArtifactIdRef,
  closeArtifactRef,
  closeProof,
  setMobileAsideOpen,
  room,
  panels,
}: UseEvidenceOpeningOptions) {
  const {
    setThreadRoot,
    setFocusThreadReplyId,
    setCitationTarget,
    proofTarget,
    setProofTarget,
    returnThreadRef,
    proofReturnFocusRef,
    citationSeqRef,
  } = panels;
  const { messages, files } = room;
  const clearSidePanels = () => {
    setCitationTarget(null);
    setProofTarget(null);
    setShareMessage(null);
    setThreadRoot(null);
    setFocusThreadReplyId(null);
    setMobileAsideOpen(false);
  };
  const openProof = useCallback((next: ProofTarget) => {
    ifDiscardable(() => {
      const cur = document.activeElement;
      if (cur instanceof HTMLElement && !cur.closest(".proof-drawer")) {
        proofReturnFocusRef.current = cur;
      }
      citationSeqRef.current++;
      returnThreadRef.current = null;
      closeEvidencePanel({ force: true });
      if (activeArtifactRef.current || initialArtifactIdRef.current) closeArtifactRef.current();
      clearSidePanels();
      setProofTarget(next);
    });
  }, []);
  const roomProof = useRoomProof({
    messages,
    files,
    proofTarget,
    setProofTarget,
    closeProof,
    openProof,
  });
  const closeOpenDocument = () => {
    closeEvidencePanel({ force: true });
    if (activeArtifact || initialArtifactId) closeArtifact();
  };
  return { clearSidePanels, roomProof, closeOpenDocument };
}

type UseCitationOpeningOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  lastSpaceIdRef: RefObject<string>;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openArtifact: OpenArtifact;
  openDiverge: (m: Message) => void;
  room: ReturnType<typeof useRoomState>;
  panels: UseEvidenceOpeningOptions["panels"];
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  clearSidePanels: () => void;
  closeOpenDocument: () => void;
};

type UseRowPanelsOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openArtifact: OpenArtifact;
  openDiverge: (m: Message) => void;
  panels: UseCitationOpeningOptions["panels"];
  roomMessaging: UseCitationOpeningOptions["roomMessaging"];
  clearSidePanels: () => void;
  closeOpenDocument: () => void;
  openCitation: (target: CitationTarget, opts?: { fromThread?: Message | null }) => void;
};

function useRowPanels({
  spaceId,
  onRefreshSpaces,
  onApprovalsChanged,
  onOpenTask,
  setShareMessage,
  markThreadSeen,
  openArtifact,
  openDiverge,
  panels,
  roomMessaging,
  clearSidePanels,
  closeOpenDocument,
  openCitation,
}: UseRowPanelsOptions) {
  const { setThreadRoot, lineageReq, divergeMessage, inviteOpen, diffReq, returnThreadRef, citationSeqRef } =
    panels;
  const { handleRerun, handleCancelTask, handlePinMessage, handleUnpinMemory } = roomMessaging;
  const leaveForPanel = (openPanel: () => void) => {
    ifDiscardable(() => {
      citationSeqRef.current++;
      returnThreadRef.current = null;
      closeOpenDocument();
      clearSidePanels();
      openPanel();
    });
  };
  const openShare = (m: Message) => leaveForPanel(() => setShareMessage(m));
  const openThread = (m: Message) =>
    leaveForPanel(() => {
      setThreadRoot(m);
      markThreadSeen(m.message_id, m.last_reply_at);
    });
  useEffect(() => {
    if (divergeMessage || inviteOpen || diffReq || lineageReq) {
      closeEvidencePanel();
    }
  }, [divergeMessage, inviteOpen, diffReq, lineageReq]);
  const rowActions = {
    openCitation,
    openArtifact,
    openThread,
    onOpenTask,
    handleCancelTask,
    handlePinMessage,
    handleUnpinMemory,
    openShare,
    openDiverge,
    handleRerun,
    onRefreshSpaces,
    onApprovalsChanged,
    spaceId,
  };
  return rowActions;
}

function useCitationOpening({
  spaceId,
  onRefreshSpaces,
  onApprovalsChanged,
  onOpenTask,
  lastSpaceIdRef,
  setShareMessage,
  markThreadSeen,
  openArtifact,
  openDiverge,
  room,
  panels,
  roomMessaging,
  clearSidePanels,
  closeOpenDocument,
}: UseCitationOpeningOptions) {
  const { setCitationTarget, returnThreadRef, citationSeqRef } = panels;
  const { setFiles, filesRef } = room;
  const showCitationPanel = (target: CitationTarget, fromThread: Message | null) => {
    ifDiscardable(() => {
      closeOpenDocument();
      clearSidePanels();
      returnThreadRef.current = fromThread;
      setCitationTarget(target);
    });
  };

  const openCitation = (target: CitationTarget, opts?: { fromThread?: Message | null }) => {
    const seq = ++citationSeqRef.current;
    const fromThread = opts?.fromThread ?? null;
    const id = target.artifactId;
    const stale = () => seq !== citationSeqRef.current || lastSpaceIdRef.current !== spaceId;
    const showPanel = () => {
      if (!stale()) showCitationPanel(target, fromThread);
    };
    if (!id) return showPanel();
    const openFile = () => {
      const show = (at?: Located) => {
        if (!stale())
          rowActionRef.current.openArtifact(id, at?.page, at?.quote, at?.ord, {
            anchor: at?.anchor,
            fromThread,
          });
      };
      if (!target.claimContext && !target.quote) show();
      else locateCitation(target).then(show, () => show());
    };
    if (filesRef.current.some((f) => f.artifact_id === id)) return openFile();
    api.artifacts(spaceId).then((list) => {
      if (stale()) return;
      if (!list.some((f) => f.artifact_id === id)) return showPanel();
      filesRef.current = list;
      setFiles(list);
      openFile();
    }, showPanel);
  };
  const rowActions = useRowPanels({
    spaceId,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
    setShareMessage,
    markThreadSeen,
    openArtifact,
    openDiverge,
    panels,
    roomMessaging,
    clearSidePanels,
    closeOpenDocument,
    openCitation,
  });

  const rowActionRef = useRef(rowActions);
  rowActionRef.current = rowActions;
  return { openCitation, rowActionRef };
}

function useRowCommands(
  {
    spaceId,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
    lastSpaceIdRef,
    setShareMessage,
    markThreadSeen,
    openArtifact,
    openDiverge,
    room,
    panels,
    roomMessaging,
  }: UseEvidenceOpeningOptions,
  clearSidePanels: () => void,
  closeOpenDocument: () => void,
) {
  const { openCitation, rowActionRef } = useCitationOpening({
    spaceId,
    onRefreshSpaces,
    onApprovalsChanged,
    onOpenTask,
    lastSpaceIdRef,
    setShareMessage,
    markThreadSeen,
    openArtifact,
    openDiverge,
    room,
    panels,
    roomMessaging,
    clearSidePanels,
    closeOpenDocument,
  });

  return { openCitation, rowActionRef };
}

export function useEvidenceOpening(options: UseEvidenceOpeningOptions) {
  const { panels } = options;

  const { setLineageReq } = panels;

  const { clearSidePanels, roomProof, closeOpenDocument } = useProofOpening(options);
  const { proofActionsApi, liveProofTarget } = roomProof;
  const { openCitation, rowActionRef } = useRowCommands(options, clearSidePanels, closeOpenDocument);

  return { setLineageReq, proofActionsApi, liveProofTarget, openCitation, rowActionRef };
}
