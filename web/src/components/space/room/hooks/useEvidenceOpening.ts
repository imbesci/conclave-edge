import { type ProofTarget, computeOutdatedSources } from "@/components/verification/proof/ProofContext";
import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import { type Message, type Artifact, api } from "@/lib/api";
import { indexCitations } from "@/lib/citations/citation-index";
import { type CitationTarget, type Located, locateCitation } from "@/lib/citations/cite-locate";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { useRoomMessaging } from "./useRoomMessaging";
import { usePanelState } from "./usePanelState";
import { useRoomState } from "./useRoomState";

type UseProofActionsOptions = {
  messages: Message[];
  files: Artifact[];
  proofTarget: ProofTarget | null;
  setProofTarget: Dispatch<SetStateAction<ProofTarget | null>>;
  closeProof: () => void;
  openProof: (next: ProofTarget) => void;
};
export function useProofActions({
  messages,
  files,
  proofTarget,
  setProofTarget,
  closeProof,
  openProof,
}: UseProofActionsOptions) {
  const proofActionsApi = useMemo(
    () => ({
      openProof,
      closeProof,
      selectProofClaim: (n: number | null) =>
        setProofTarget((prev) => (prev ? { ...prev, focusedClaim: n } : null)),
    }),
    [openProof, closeProof],
  );
  const liveProofTarget = useMemo<ProofTarget | null>(() => {
    if (!proofTarget) return null;
    const liveMsg =
      messages.find((m) => m.message_id === proofTarget.message.message_id) ?? proofTarget.message;
    const liveText = String(liveMsg.body?.text ?? "");
    const liveSources = Array.isArray(liveMsg.body?.sources) ? liveMsg.body.sources : [];
    const liveCitations = indexCitations(liveText, liveSources, files);
    const liveOutdated = computeOutdatedSources(liveCitations, files, liveMsg.created_at);
    return {
      ...proofTarget,
      message: liveMsg,
      citations: liveCitations,
      outdatedFiles: liveOutdated,
    };
  }, [proofTarget, messages, files]);
  return { proofActionsApi, liveProofTarget };
}
type UseEvidenceOpeningOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  lastSpaceIdRef: RefObject<string>;
  panels: ReturnType<typeof usePanelState>;
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  closeArtifact: () => void;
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
  initialArtifactIdRef: RefObject<string | undefined>;
  closeArtifactRef: RefObject<() => void>;
  closeProof: () => void;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  roomMessaging: ReturnType<typeof useRoomMessaging>;
  openDiverge: (m: Message) => void;
  room: ReturnType<typeof useRoomState>;
};
export function useEvidenceOpening({
  spaceId,
  initialArtifactId,
  onRefreshSpaces,
  onApprovalsChanged,
  onOpenTask,
  lastSpaceIdRef,
  panels,
  activeArtifact,
  setShareMessage,
  markThreadSeen,
  openArtifact,
  closeArtifact,
  activeArtifactRef,
  initialArtifactIdRef,
  closeArtifactRef,
  closeProof,
  setMobileAsideOpen,
  roomMessaging,
  openDiverge,
  room,
}: UseEvidenceOpeningOptions) {
  const { messages, files, setFiles, filesRef } = room;

  const {
    setThreadRoot,
    setFocusThreadReplyId,
    setCitationTarget,
    proofTarget,
    setProofTarget,
    lineageReq,
    setLineageReq,
    divergeMessage,
    inviteOpen,
    diffReq,
    returnThreadRef,
    proofReturnFocusRef,
    citationSeqRef,
  } = panels;
  const { handleRerun, handleCancelTask, handlePinMessage, handleUnpinMemory } = roomMessaging;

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
      setCitationTarget(null);
      setShareMessage(null);
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
      setProofTarget(next);
    });
  }, []);
  const { proofActionsApi, liveProofTarget } = useProofActions({
    messages,
    files,
    proofTarget,
    setProofTarget,
    closeProof,
    openProof,
  });
  const showCitationPanel = (target: CitationTarget, fromThread: Message | null) => {
    ifDiscardable(() => {
      closeEvidencePanel({ force: true });
      if (activeArtifact || initialArtifactId) closeArtifact();
      setProofTarget(null);
      setShareMessage(null);
      returnThreadRef.current = fromThread;
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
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
  const openShare = (m: Message) => {
    ifDiscardable(() => {
      citationSeqRef.current++;
      returnThreadRef.current = null;
      closeEvidencePanel({ force: true });
      if (activeArtifact || initialArtifactId) closeArtifact();
      setCitationTarget(null);
      setProofTarget(null);
      setThreadRoot(null);
      setFocusThreadReplyId(null);
      setMobileAsideOpen(false);
      setShareMessage(m);
    });
  };
  const openThread = (m: Message) => {
    ifDiscardable(() => {
      citationSeqRef.current++;
      returnThreadRef.current = null;
      closeEvidencePanel({ force: true });
      if (activeArtifact || initialArtifactId) closeArtifact();
      setCitationTarget(null);
      setProofTarget(null);
      setShareMessage(null);
      setMobileAsideOpen(false);
      setFocusThreadReplyId(null);
      setThreadRoot(m);
      markThreadSeen(m.message_id, m.last_reply_at);
    });
  };
  useEffect(() => {
    if (divergeMessage || inviteOpen || diffReq || lineageReq) {
      closeEvidencePanel();
    }
  }, [divergeMessage, inviteOpen, diffReq, lineageReq]);
  const rowActionRef = useRef({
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
  });
  rowActionRef.current = {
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
  return { setLineageReq, proofActionsApi, liveProofTarget, openCitation, rowActionRef };
}
