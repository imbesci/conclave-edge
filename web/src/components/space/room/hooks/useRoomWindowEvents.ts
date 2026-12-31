import { typingInField } from "@/lib/format/typing-in-field";
import { type RefObject, type Dispatch, type SetStateAction, useEffect } from "react";
import type { SpaceComposerHandle } from "../../composer/composer-types";
import { useRoomPanelClosing } from "./useRoomPanelClosing";
import { usePanelState } from "./usePanelState";
import { useRoomLoading } from "./useRoomLoading";
import type { ActiveArtifact } from "../room-types";
import type { Message } from "@/lib/api";

type UseRoomWindowEventsOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  panels: ReturnType<typeof usePanelState>;
  composerRef: RefObject<SpaceComposerHandle | null>;
  roomLoading: ReturnType<typeof useRoomLoading>;
  roomPanelClosing: ReturnType<typeof useRoomPanelClosing>;
  mobileAsideOpen: boolean;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
};
type UseOpenArtifactFromLinkOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  setActiveArtifact: Dispatch<SetStateAction<ActiveArtifact | null>>;
  activeArtifactRef: RefObject<ActiveArtifact | null>;
  returnThreadRef: RefObject<Message | null>;
};

function useOpenArtifactFromLink({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  setMobileAsideOpen,
  setActiveArtifact,
  activeArtifactRef,
  returnThreadRef,
}: UseOpenArtifactFromLinkOptions) {
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const commentId = initialArtifactCommentId ?? urlParams.get("comment");
    const reviewId = initialArtifactReviewId ?? urlParams.get("review");
    if (activeArtifactRef.current && activeArtifactRef.current.id !== initialArtifactId)
      returnThreadRef.current = null;
    setActiveArtifact((prev) => {
      if (!initialArtifactId) return null;
      if (
        prev?.id === initialArtifactId &&
        (prev.page ?? null) === (initialArtifactPage ?? null) &&
        (prev.highlight ?? null) === (initialArtifactHighlight ?? null) &&
        (prev.commentId ?? null) === (commentId ?? null) &&
        (prev.reviewId ?? null) === (reviewId ?? null)
      ) {
        return prev;
      }
      return {
        id: initialArtifactId,
        page: initialArtifactPage ?? null,
        highlight: initialArtifactHighlight ?? null,
        commentId,
        reviewId,
      };
    });
  }, [
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
  ]);
  useEffect(() => {
    let lastW = window.innerWidth;
    const onResize = () => {
      const w = window.innerWidth;
      if (w !== lastW) {
        lastW = w;
        if (w > 740) setMobileAsideOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
}

function useRoomKeyboard({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  composerRef,
  mobileAsideOpen,
  setMobileAsideOpen,
  roomLoading,
  roomPanelClosing,
  panels,
}: UseRoomWindowEventsOptions) {
  const {
    threadRoot,
    setThreadRoot,
    citationTarget,
    proofTarget,
    lineageReq,
    divergeMessage,
    setDivergeMessage,
    inviteOpen,
    diffReq,
    diverging,
    returnThreadRef,
  } = panels;
  const { setActiveArtifact, shareMessage, setShareMessage } = roomLoading;
  const { activeArtifactRef, closeProof, closeCitation } = roomPanelClosing;
  useOpenArtifactFromLink({
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    setMobileAsideOpen,
    setActiveArtifact,
    activeArtifactRef,
    returnThreadRef,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest(".office-canvas")) return;
      if (diffReq || lineageReq || inviteOpen) return;
      if (divergeMessage) {
        if (!diverging) {
          e.preventDefault();
          setDivergeMessage(null);
        }
        return;
      }
      if (proofTarget) {
        if (e.target instanceof Element && e.target.closest(".proof-drawer") && typingInField(e.target))
          return;
        e.preventDefault();
        closeProof();
        return;
      }
      if (citationTarget) {
        e.preventDefault();
        closeCitation();
        return;
      }
      if (shareMessage) {
        e.preventDefault();
        setShareMessage(null);
        return;
      }
      if (threadRoot) {
        if (e.target instanceof Element && e.target.closest(".thread-drawer") && typingInField(e.target))
          return;
        e.preventDefault();
        setThreadRoot(null);
        return;
      }
      if (mobileAsideOpen) {
        e.preventDefault();
        setMobileAsideOpen(false);
        return;
      }
      if (composerRef.current?.dismissEscape()) return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    divergeMessage,
    diverging,
    diffReq,
    lineageReq,
    inviteOpen,
    proofTarget,
    citationTarget,
    shareMessage,
    threadRoot,
    mobileAsideOpen,
  ]);
}

export function useRoomWindowEvents(options: UseRoomWindowEventsOptions) {
  useRoomKeyboard(options);
}
