import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";

import {
  type Artifact,
  type ArtifactDetail,
  type ChartSpec,
  type DiffResult,
  type Person,
  type ThreadModelPref,
} from "@/lib/api";
import { parseChartSpec } from "@/lib/files/chart-spec";
import { type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { type ReviewAnchor, type ReviewRole } from "@/lib/review/review-types";
import { SpaceContext, useSpace } from "@/lib/rooms/space-context";
import { useFeature } from "@/lib/account/feature-flags";
import { cn } from "@/lib/utils";
import { CommentsPanel } from "../../review/comments/CommentsPanel";
import { TrackedChangesPanel } from "../../review/tracked-changes/TrackedChangesPanel";
import "../../review/review.css";
import { Button } from "@/components/ui/Button";
import { ExtractedTextTab } from "../../grids/extracted-text/ExtractedTextTab";
import { WorkbookCheckPanel } from "../../verification/artifact/WorkbookCheckPanel";
import { useDrawerSize } from "./hooks/useDrawerSize";
import { MIN_WIDTH, DEFAULT_WIDTH } from "./drawer-width";
import { ArtifactRevisePanel } from "./ArtifactRevisePanel";
import { effectiveRenderMode } from "./artifact-helpers";
import { useEffectivePeople } from "./hooks/useEffectivePeople";
import { useDirtyGuards } from "./hooks/useDirtyGuards";
import { useArtifactReviews } from "./hooks/useArtifactReviews";
import { useVersionSwitching } from "./hooks/useVersionSwitching";
import { useCommentMarks } from "./hooks/useCommentMarks";
import { useRevisionRequest } from "./hooks/useRevisionRequest";
import { DrawerResizer } from "./DrawerResizer";
import { ArtifactHead } from "./ArtifactHead";
import { ArtifactToolbar } from "./ArtifactToolbar";
import { OfficePreviewPane } from "./OfficePreviewPane";
import { ArtifactPreviewBody } from "./ArtifactPreviewBody";
import { DirectEditPane } from "./DirectEditPane";
import { useDrawerPreview } from "./hooks/useDrawerPreview";

export type ArtifactDrawerHandle = {
  ifDiscardable: (proceed: () => void) => void;
};

type ArtifactDrawerProps = {
  spaceId: string;
  me?: string;
  artifactId: string;
  initialPage?: number | null;
  initialOrd?: number | null;
  initialFocusAnchor?: ReviewAnchor | null;
  initialCommentId?: string | null;
  initialReviewId?: string | null;
  highlight?: string | null;
  jump?: number;
  people?: Person[];
  modelPref?: ThreadModelPref;
  liveRefreshTick?: number;
  escapeDisabled?: boolean;
  layout?: "split" | "panel" | "embedded";
  onClose: () => void;
  onSelectArtifact: (artifactId: string) => void;
  onCompareVersions?: (pair: { leftId: string; rightId: string }) => void;
  onShowDiffResult?: (diff: DiffResult) => void;
  onRevised?: (ev: { task_id: string }) => void;
  onVersionSaved?: (created: Artifact) => void;
  onLineage?: (artifactId: string) => void;
  onFullChange?: (full: boolean) => void;
};

const DIRECT_EDIT_MODES = new Set(["markdown", "chart", "html", "svg", "mermaid", "text", "csv", "json"]);

export const ArtifactDrawer = forwardRef<ArtifactDrawerHandle, ArtifactDrawerProps>(function ArtifactDrawer(
  {
    spaceId,
    me: meProp,
    artifactId,
    initialPage = null,
    initialOrd = null,
    initialFocusAnchor = null,
    initialCommentId = null,
    initialReviewId = null,
    highlight = null,
    jump = 0,
    people,
    modelPref,
    liveRefreshTick = 0,
    escapeDisabled = false,
    layout = "split",
    onClose,
    onSelectArtifact,
    onCompareVersions,
    onShowDiffResult,
    onRevised,
    onVersionSaved,
    onLineage,
    onFullChange,
  },
  ref,
) {
  const { me: ctxMe, closed: ctxClosed } = useSpace();
  const me = meProp || ctxMe;
  const [fetchedClosed, setFetchedClosed] = useState(false);
  const closed = Boolean(ctxClosed) || fetchedClosed;
  const roomContext = useMemo(() => ({ spaceId, me, closed }), [spaceId, me, closed]);
  const effectivePeople = useEffectivePeople(spaceId, people, setFetchedClosed);
  const canInlineVisuals = useFeature("inline_visuals");
  const canDiagrams = useFeature("diagrams");
  const canInBrowserEditing = useFeature("in_browser_editing");
  const canDocReview = useFeature("document_review");
  const canVerification = useFeature("verification");
  const [detail, setDetail] = useState<ArtifactDetail | undefined>(undefined);
  const detailRef = useRef<ArtifactDetail | undefined>(undefined);
  detailRef.current = detail;
  const [loadedText, setLoadedText] = useState<string | null>(null);
  const textContent = loadedText ?? "";
  const [selectedDiagramElements, setSelectedDiagramElements] = useState<SelectedDiagramElement[]>([]);
  useEffect(() => {
    setSelectedDiagramElements([]);
  }, [artifactId]);
  const { officeRef, directEditorRef, embeddedDiagramRef, ifDocDiscardable } = useDirtyGuards();
  useImperativeHandle(ref, () => ({ ifDiscardable: ifDocDiscardable }), [ifDocDiscardable]);
  const drawerSize = useDrawerSize(layout, onFullChange);
  const { drawerRef, computeBounds, drawerWidth, persistWidth, overlayMode, resizing, full, setFull } =
    drawerSize;
  const requestClose = useCallback(() => {
    ifDocDiscardable(onClose);
  }, [ifDocDiscardable, onClose]);
  const artifactReviews = useArtifactReviews({
    spaceId,
    artifactId,
    escapeDisabled,
    setDetail,
    requestClose,
  });
  const { refreshComments, reviews, refreshReviews } = artifactReviews;
  const refreshCommentsRef = useRef(refreshComments);
  refreshCommentsRef.current = refreshComments;
  const refreshReviewsRef = useRef(refreshReviews);
  refreshReviewsRef.current = refreshReviews;
  const [focusAnchor, setFocusAnchor] = useState<ReviewAnchor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [tab, setTab] = useState<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">(
    "preview",
  );
  const [officeAlive, setOfficeAlive] = useState(false);
  const [directEditorAlive, setDirectEditorAlive] = useState(false);
  const drawerPreview = useDrawerPreview({
    spaceId,
    artifactId,
    initialPage,
    initialOrd,
    initialFocusAnchor,
    initialCommentId,
    initialReviewId,
    highlight,
    jump,
    liveRefreshTick,
    canDocReview,
    detail,
    setDetail,
    detailRef,
    loadedText,
    setLoadedText,
    artifactReviews,
    refreshCommentsRef,
    refreshReviewsRef,
    setFocusAnchor,
    setLoading,
    setError,
    tab,
    setTab,
    setOfficeAlive,
    setDirectEditorAlive,
  });
  const {
    textInexact,
    blocks,
    trackedChanges,
    trackedLoading,
    pendingAnchor,
    setPendingAnchor,
    selectedCommentId,
    setSelectedCommentId,
    failedContentId,
    setContentTry,
    contentLoading,
  } = drawerPreview;
  const artifact = detail?.artifact;
  const versions = detail?.versions ?? [];
  const chunks = detail?.chunks ?? [];
  const comments = detail?.comments ?? [];
  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const mode = effectiveRenderMode(artifact);
  const isOffice = mode === "docx" || mode === "xlsx" || mode === "pptx";
  const textFailed = mode !== "image" && failedContentId === artifactId;
  const canDirectEdit = canInBrowserEditing && DIRECT_EDIT_MODES.has(mode) && !contentLoading && !closed;
  const chartSpec: ChartSpec | undefined = useMemo(() => {
    if (mode !== "chart" || !textContent) return undefined;
    return parseChartSpec(textContent) ?? undefined;
  }, [mode, textContent]);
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
  const { handleSwitchTab, handleSwitchVersion, handleRequestComment } = versionSwitching;
  const onRequestComment = closed || !canDocReview ? undefined : handleRequestComment;
  const { handleClickCommentMark, handleSelectComment } = useCommentMarks({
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
  const { setScopeDiagramSelection, mermaidRef, handleDownloadVisual } = revisionRequest;
  const toggleExpand = () => {
    const { maxW } = computeBounds();
    const wide = Math.max(MIN_WIDTH, maxW);
    persistWidth(drawerWidth >= wide - 40 ? Math.min(DEFAULT_WIDTH, maxW) : wide);
  };
  return (
    <SpaceContext value={roomContext}>
      <aside
        ref={drawerRef}
        className={cn(
          "drawer artifact-drawer",
          overlayMode && layout !== "embedded" && "is-overlay",
          layout === "embedded" && "is-embedded",
          resizing && "sidebar-resizing",
          full && "is-full",
        )}
        data-testid="conclave-artifact-drawer"
        style={
          {
            "--art-drawer-w": `${drawerWidth}px`,
            "--artifact-w": `${drawerWidth}px`,
            width: layout === "embedded" ? "100%" : drawerWidth,
          } as React.CSSProperties
        }
        aria-label="Document workspace"
      >
        {layout !== "embedded" && <DrawerResizer drawerSize={drawerSize} toggleExpand={toggleExpand} />}

        {layout !== "embedded" && (
          <ArtifactHead
            full={full}
            setFull={setFull}
            requestClose={requestClose}
            artifact={artifact}
            mode={mode}
          />
        )}

        {artifact && (
          <ArtifactToolbar
            onCompareVersions={onCompareVersions}
            onLineage={onLineage}
            closed={closed}
            canDiagrams={canDiagrams}
            canDocReview={canDocReview}
            canVerification={canVerification}
            selectedDiagramElements={selectedDiagramElements}
            tab={tab}
            trackedChanges={trackedChanges}
            artifact={artifact}
            versions={versions}
            chunks={chunks}
            openComments={openComments}
            mode={mode}
            canDirectEdit={canDirectEdit}
            versionSwitching={versionSwitching}
            reviseOpen={reviseOpen}
            setReviseOpen={setReviseOpen}
            handleDownloadVisual={handleDownloadVisual}
          />
        )}

        {reviseOpen && !closed && artifact && (
          <ArtifactRevisePanel
            selectedDiagramElements={selectedDiagramElements}
            openComments={openComments}
            mode={mode}
            revisePrompt={revisePrompt}
            setRevisePrompt={setRevisePrompt}
            reviseRole={reviseRole}
            setReviseRole={setReviseRole}
            includeComments={includeComments}
            setIncludeComments={setIncludeComments}
            revisionRequest={revisionRequest}
          />
        )}

        <div className={cn("artifact-body", isOffice && tab === "preview" && "is-office")}>
          {loading && (
            <div className="office-loading">
              <span className="dot running" />
              <span>Loading document…</span>
            </div>
          )}
          {error && (
            <div className="alert-box" style={{ margin: 14 }}>
              {error}
            </div>
          )}

          {!loading &&
            !error &&
            artifact &&
            isOffice &&
            (tab === "preview" || (tab === "comments" && officeAlive)) && (
              <OfficePreviewPane
                spaceId={spaceId}
                onSelectArtifact={onSelectArtifact}
                onVersionSaved={onVersionSaved}
                officeRef={officeRef}
                tab={tab}
                setOfficeAlive={setOfficeAlive}
                blocks={blocks}
                focusAnchor={focusAnchor}
                artifact={artifact}
                comments={comments}
                mode={mode}
                handleSwitchVersion={handleSwitchVersion}
                onRequestComment={onRequestComment}
                handleClickCommentMark={handleClickCommentMark}
              />
            )}

          {!loading &&
            !error &&
            artifact &&
            (tab === "preview" || tab === "edit") &&
            !contentLoading &&
            textFailed && (
              <div className="alert-box" role="alert" style={{ margin: 14 }}>
                <div style={{ marginBottom: 8 }}>
                  This file's text could not be loaded, so it can't be shown or edited yet.
                </div>
                <Button size="sm" variant="outline" onClick={() => setContentTry((n) => n + 1)}>
                  Try again
                </Button>
              </div>
            )}
          {!loading && !error && artifact && tab === "edit" && textInexact && (
            <div className="alert-box" role="alert" style={{ margin: 14 }}>
              This file isn't valid UTF-8 text and can't be edited here. Save it as UTF-8 and upload it again
              to edit it.
            </div>
          )}
          {!loading && !error && artifact && tab === "edit" && contentLoading && (
            <div className="office-loading">
              <span className="dot running" />
              <span>Loading text…</span>
            </div>
          )}

          {!loading &&
            !error &&
            artifact &&
            tab === "preview" &&
            !isOffice &&
            (contentLoading || !textFailed) && (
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
                artifact={artifact}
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
            )}

          {!loading &&
            !error &&
            artifact &&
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
                artifact={artifact}
                mode={mode}
                handleSwitchVersion={handleSwitchVersion}
              />
            )}

          {!loading && !error && artifact && canDocReview && tab === "changes" && mode === "docx" && (
            <TrackedChangesPanel
              spaceId={spaceId}
              artifactId={artifact.artifact_id}
              version={artifact.version ?? 1}
              changes={trackedChanges}
              loading={trackedLoading}
              onSettled={(created) => {
                onVersionSaved?.(created);
                onSelectArtifact(created.artifact_id);
                setTab("preview");
              }}
              onOpenVersion={handleSwitchVersion}
            />
          )}

          {!loading && !error && artifact && tab === "extracted" && (
            <ExtractedTextTab
              spaceId={spaceId}
              artifactId={artifact.artifact_id}
              mode={mode}
              initialPage={initialPage}
              initialOrd={initialOrd}
              highlight={highlight}
              fallbackChunks={chunks}
              onRequestComment={onRequestComment}
            />
          )}

          {!loading && !error && artifact && canVerification && tab === "formulas" && mode === "xlsx" && (
            <WorkbookCheckPanel
              artifactId={artifact.artifact_id}
              onJumpToCell={(sheet, cell) => {
                handleSwitchTab("preview", () =>
                  setFocusAnchor({
                    kind: "cell",
                    ...(sheet ? { sheet } : {}),
                    range: cell || "",
                  }),
                );
              }}
            />
          )}

          {!loading && !error && artifact && canDocReview && tab === "comments" && (
            <CommentsPanel
              spaceId={spaceId}
              me={me}
              artifact={artifact}
              mode={mode}
              versions={versions}
              comments={comments}
              reviews={reviews}
              people={effectivePeople}
              textContent={textContent}
              blocks={blocks}
              chartSpec={chartSpec}
              modelPref={modelPref}
              pendingAnchor={pendingAnchor}
              selectedCommentId={selectedCommentId}
              onClearPendingAnchor={() => setPendingAnchor(null)}
              onSelectComment={handleSelectComment}
              onCommentsChanged={() => void refreshComments()}
              onReviewsChanged={() => void refreshReviews()}
              onOpenVersion={handleSwitchVersion}
              onCompareVersions={onCompareVersions}
            />
          )}
        </div>
      </aside>
    </SpaceContext>
  );
});
