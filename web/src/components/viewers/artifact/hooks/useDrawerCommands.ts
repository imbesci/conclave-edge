import type { ReviewRole } from "@/lib/review/review-types";
import { useState } from "react";
import type { ArtifactDrawerProps } from "../artifact-drawer-props";
import { MIN_WIDTH, DEFAULT_WIDTH } from "../drawer-width";
import { useCommentMarks } from "./useCommentMarks";
import { useDrawerDocument } from "./useDrawerDocument";
import { useDrawerState } from "./useDrawerState";
import { useRevisionRequest } from "./useRevisionRequest";
import { useVersionSwitching } from "./useVersionSwitching";

export function useDrawerCommands(
  props: ArtifactDrawerProps,
  drawerState: ReturnType<typeof useDrawerState>,
  drawerDocument: ReturnType<typeof useDrawerDocument>,
) {
  const {
    closed,
    canInBrowserEditing,
    canDocReview,
    canVerification,
    selectedDiagramElements,
    dirtyGuards,
    drawerSize,
    setFocusAnchor,
    tab,
    setTab,
    officeAlive,
    setOfficeAlive,
    directEditorAlive,
    setDirectEditorAlive,
  } = drawerState;
  const { drawerPreview, artifact, versions, openComments, mode, isOffice, canDirectEdit } = drawerDocument;
  const { spaceId, artifactId, onSelectArtifact, onRevised } = props;
  const { embeddedDiagramRef, ifDocDiscardable } = dirtyGuards;
  const { computeBounds, drawerWidth, persistWidth } = drawerSize;
  const { setPendingAnchor, setSelectedCommentId } = drawerPreview;
  const versionSwitching = useVersionSwitching({
    artifactId,
    onSelectArtifact,
    ifDocDiscardable,
    tab,
    setTab,
    officeAlive,
    setOfficeAlive,
    directEditorAlive,
    setDirectEditorAlive,
    setPendingAnchor,
    artifact,
    versions,
    isOffice,
    canDirectEdit,
  });
  const { handleSwitchTab, handleRequestComment } = versionSwitching;
  const onRequestComment = closed || !canDocReview ? undefined : handleRequestComment;
  const commentMarks = useCommentMarks({
    canInBrowserEditing,
    canDocReview,
    canVerification,
    tab,
    setTab,
    setDirectEditorAlive,
    setSelectedCommentId,
    setFocusAnchor,
    handleSwitchTab,
  });
  const [includeComments, setIncludeComments] = useState(true);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [revisePrompt, setRevisePrompt] = useState("");
  const [reviseRole, setReviseRole] = useState<ReviewRole>("lead");
  const revisionRequest = useRevisionRequest({
    spaceId,
    artifactId,
    onRevised,
    selectedDiagramElements,
    embeddedDiagramRef,
    tab,
    artifact,
    openComments,
    mode,
    setReviseOpen,
    revisePrompt,
    setRevisePrompt,
    reviseRole,
    includeComments,
  });
  const toggleExpand = () => {
    const { maxW } = computeBounds();
    const wide = Math.max(MIN_WIDTH, maxW);
    persistWidth(drawerWidth >= wide - 40 ? Math.min(DEFAULT_WIDTH, maxW) : wide);
  };
  return {
    versionSwitching,
    onRequestComment,
    commentMarks,
    includeComments,
    setIncludeComments,
    reviseOpen,
    setReviseOpen,
    revisePrompt,
    setRevisePrompt,
    reviseRole,
    setReviseRole,
    revisionRequest,
    toggleExpand,
  };
}
