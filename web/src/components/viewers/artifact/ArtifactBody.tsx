import type { EmbeddedDiagramPanelHandle } from "@/components/diagrams/card/EmbeddedDiagramPanel";
import type { Artifact, ArtifactComment } from "@/lib/api";
import type { ReviewAnchor, DocumentBlock } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import type { RefObject } from "react";
import type { OfficeViewerHandle } from "../office/office-viewer-types";
import type { ArtifactDrawerProps } from "./artifact-drawer-props";
import { ArtifactNotices } from "./ArtifactNotices";
import { ArtifactPreviewBody } from "./ArtifactPreviewBody";
import { ArtifactReviewPane } from "./ArtifactReviewPane";
import { DirectEditPane } from "./DirectEditPane";
import { useDrawerCommands } from "./hooks/useDrawerCommands";
import { useDrawerDocument } from "./hooks/useDrawerDocument";
import { useDrawerState } from "./hooks/useDrawerState";
import { OfficePreviewPane } from "./OfficePreviewPane";

type ArtifactBodyProps = {
  props: ArtifactDrawerProps;
  drawerState: ReturnType<typeof useDrawerState>;
  drawerDocument: ReturnType<typeof useDrawerDocument>;
  drawerCommands: ReturnType<typeof useDrawerCommands>;
};
type PreviewSectionProps = {
  props: ArtifactBodyProps["props"];
  drawerState: ArtifactBodyProps["drawerState"];
  drawerDocument: ArtifactBodyProps["drawerDocument"];
  openArtifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  revisionRequest: ArtifactBodyProps["drawerCommands"]["revisionRequest"];
  embeddedDiagramRef: RefObject<EmbeddedDiagramPanelHandle | null>;
  handleSwitchVersion: (nextId: string) => void;
  handleClickCommentMark: (commentId: string) => void;
};
function PreviewSection({
  props,
  drawerState,
  drawerDocument,
  openArtifact,
  onRequestComment,
  revisionRequest,
  embeddedDiagramRef,
  handleSwitchVersion,
  handleClickCommentMark,
}: PreviewSectionProps) {
  const { spaceId, initialPage = null, highlight = null, onVersionSaved } = props;
  const { closed, canInlineVisuals, canDiagrams, textContent, setSelectedDiagramElements, focusAnchor } =
    drawerState;
  const { drawerPreview, versions, chunks, comments, mode, chartSpec } = drawerDocument;
  const { setScopeDiagramSelection, mermaidRef } = revisionRequest;
  return (
    <ArtifactPreviewBody
      spaceId={spaceId}
      initialPage={initialPage}
      highlight={highlight}
      onVersionSaved={onVersionSaved}
      closed={closed}
      canInlineVisuals={canInlineVisuals}
      canDiagrams={canDiagrams}
      textContent={textContent}
      setSelectedDiagramElements={setSelectedDiagramElements}
      embeddedDiagramRef={embeddedDiagramRef}
      focusAnchor={focusAnchor}
      drawerPreview={drawerPreview}
      artifact={openArtifact}
      versions={versions}
      chunks={chunks}
      comments={comments}
      mode={mode}
      chartSpec={chartSpec}
      handleSwitchVersion={handleSwitchVersion}
      onRequestComment={onRequestComment}
      handleClickCommentMark={handleClickCommentMark}
      setScopeDiagramSelection={setScopeDiagramSelection}
      mermaidRef={mermaidRef}
    />
  );
}
type ReviewSectionProps = {
  props: ArtifactBodyProps["props"];
  drawerState: ArtifactBodyProps["drawerState"];
  drawerDocument: ArtifactBodyProps["drawerDocument"];
  drawerCommands: ArtifactBodyProps["drawerCommands"];
  openArtifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  handleSelectComment: (comment: ArtifactComment) => void;
};
function ReviewSection({
  props,
  drawerState,
  drawerDocument,
  drawerCommands,
  openArtifact,
  handleSelectComment,
}: ReviewSectionProps) {
  const {
    spaceId,
    initialPage = null,
    initialOrd = null,
    highlight = null,
    modelPref,
    onSelectArtifact,
    onCompareVersions,
    onVersionSaved,
  } = props;
  const {
    me,
    effectivePeople,
    canDocReview,
    canVerification,
    textContent,
    artifactReviews,
    setFocusAnchor,
    tab,
    setTab,
  } = drawerState;
  const { drawerPreview, versions, chunks, comments, mode, chartSpec } = drawerDocument;
  const { versionSwitching, onRequestComment } = drawerCommands;
  return (
    <ArtifactReviewPane
      spaceId={spaceId}
      me={me}
      artifact={openArtifact}
      mode={mode}
      tab={tab}
      setTab={setTab}
      canDocReview={canDocReview}
      canVerification={canVerification}
      initialPage={initialPage}
      initialOrd={initialOrd}
      highlight={highlight}
      chunks={chunks}
      versions={versions}
      comments={comments}
      people={effectivePeople}
      textContent={textContent}
      chartSpec={chartSpec}
      modelPref={modelPref}
      drawerPreview={drawerPreview}
      artifactReviews={artifactReviews}
      versionSwitching={versionSwitching}
      setFocusAnchor={setFocusAnchor}
      onRequestComment={onRequestComment}
      onSelectComment={handleSelectComment}
      onVersionSaved={onVersionSaved}
      onSelectArtifact={onSelectArtifact}
      onCompareVersions={onCompareVersions}
    />
  );
}
type OfficePreviewProps = {
  props: ArtifactBodyProps["props"];
  drawerState: ArtifactBodyProps["drawerState"];
  drawerDocument: ArtifactBodyProps["drawerDocument"];
  tab: "preview" | "comments";
  openArtifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  officeRef: RefObject<OfficeViewerHandle | null>;
  blocks: DocumentBlock[];
  handleSwitchVersion: (nextId: string) => void;
  handleClickCommentMark: (commentId: string) => void;
};
function OfficePreview({
  props,
  drawerState,
  drawerDocument,
  tab,
  openArtifact,
  onRequestComment,
  officeRef,
  blocks,
  handleSwitchVersion,
  handleClickCommentMark,
}: OfficePreviewProps) {
  const { spaceId, onSelectArtifact, onVersionSaved } = props;
  const { focusAnchor, setOfficeAlive } = drawerState;
  const { comments, mode } = drawerDocument;
  return (
    <OfficePreviewPane
      spaceId={spaceId}
      onSelectArtifact={onSelectArtifact}
      onVersionSaved={onVersionSaved}
      officeRef={officeRef}
      tab={tab}
      setOfficeAlive={setOfficeAlive}
      blocks={blocks}
      focusAnchor={focusAnchor}
      artifact={openArtifact}
      comments={comments}
      mode={mode as "docx" | "xlsx" | "pptx"}
      handleSwitchVersion={handleSwitchVersion}
      onRequestComment={onRequestComment}
      handleClickCommentMark={handleClickCommentMark}
    />
  );
}
export function ArtifactBody({ props, drawerState, drawerDocument, drawerCommands }: ArtifactBodyProps) {
  const {
    loadedText,
    textContent,
    dirtyGuards,
    loading,
    error,
    tab,
    setTab,
    officeAlive,
    directEditorAlive,
    setDirectEditorAlive,
  } = drawerState;
  const { drawerPreview, artifact, openArtifact, isOffice, mode, textFailed, canDirectEdit } = drawerDocument;
  const { versionSwitching, onRequestComment, commentMarks, revisionRequest } = drawerCommands;
  const { spaceId, onSelectArtifact, onShowDiffResult, onVersionSaved } = props;
  const { officeRef, directEditorRef, embeddedDiagramRef } = dirtyGuards;
  const { textInexact, blocks, contentLoading } = drawerPreview;
  const { handleSwitchVersion } = versionSwitching;
  const { handleClickCommentMark, handleSelectComment } = commentMarks;
  return (
    <div className={cn("artifact-body", isOffice && tab === "preview" && "is-office")}>
      {openArtifact && isOffice && (tab === "preview" || (tab === "comments" && officeAlive)) && (
        <OfficePreview
          props={props}
          drawerState={drawerState}
          drawerDocument={drawerDocument}
          tab={tab}
          openArtifact={openArtifact}
          onRequestComment={onRequestComment}
          officeRef={officeRef}
          blocks={blocks}
          handleSwitchVersion={handleSwitchVersion}
          handleClickCommentMark={handleClickCommentMark}
        />
      )}

      <ArtifactNotices
        loading={loading}
        error={error}
        hasArtifact={Boolean(artifact)}
        tab={tab}
        textFailed={textFailed}
        drawerPreview={drawerPreview}
      />

      {openArtifact && tab === "preview" && !isOffice && (contentLoading || !textFailed) && (
        <PreviewSection
          props={props}
          drawerState={drawerState}
          drawerDocument={drawerDocument}
          openArtifact={openArtifact}
          onRequestComment={onRequestComment}
          revisionRequest={revisionRequest}
          embeddedDiagramRef={embeddedDiagramRef}
          handleSwitchVersion={handleSwitchVersion}
          handleClickCommentMark={handleClickCommentMark}
        />
      )}

      {openArtifact &&
        canDirectEdit &&
        loadedText !== null &&
        !textInexact &&
        (tab === "edit" || (tab === "comments" && directEditorAlive)) && (
          <DirectEditPane
            spaceId={spaceId}
            onSelectArtifact={onSelectArtifact}
            onShowDiffResult={onShowDiffResult}
            onVersionSaved={onVersionSaved}
            textContent={textContent}
            directEditorRef={directEditorRef}
            tab={tab}
            setTab={setTab}
            setDirectEditorAlive={setDirectEditorAlive}
            artifact={openArtifact}
            mode={mode}
            handleSwitchVersion={handleSwitchVersion}
          />
        )}

      {openArtifact && (
        <ReviewSection
          props={props}
          drawerState={drawerState}
          drawerDocument={drawerDocument}
          drawerCommands={drawerCommands}
          openArtifact={openArtifact}
          handleSelectComment={handleSelectComment}
        />
      )}
    </div>
  );
}
