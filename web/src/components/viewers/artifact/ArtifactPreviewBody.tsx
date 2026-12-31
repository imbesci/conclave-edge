import {
  type EmbeddedDiagramPanelHandle,
  EmbeddedDiagramPanel,
} from "@/components/diagrams/card/EmbeddedDiagramPanel";
import { RenderErrorBoundary } from "@/components/ui/ErrorBoundary";
import {
  type Artifact,
  type ArtifactVersion,
  invalidateArtifactDetail,
  type ArtifactComment,
  type ChunkRow,
  api,
  type ChartSpec,
} from "@/lib/api";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { type MermaidDiagramHandle, MermaidDiagram } from "../mermaid/MermaidDiagram";
import { SandboxedArtifactFrame } from "./SandboxedArtifactFrame";
import { PdfReviewViewer } from "@/components/review/pdf/PdfReviewViewer";
import { TextReviewViewer } from "@/components/review/text/TextReviewViewer";
import { findable } from "@/lib/files/doc-blocks";
import { useDrawerPreview } from "./hooks/useDrawerPreview";
import { InlineChart } from "../chart/InlineChart";

type ArtifactDiagramPanelProps = {
  onVersionSaved: ((created: Artifact) => void) | undefined;
  closed: boolean;
  textContent: string;
  setSelectedDiagramElements: Dispatch<SetStateAction<SelectedDiagramElement[]>>;
  embeddedDiagramRef: RefObject<EmbeddedDiagramPanelHandle | null>;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  handleSwitchVersion: (nextId: string) => void;
  setScopeDiagramSelection: Dispatch<SetStateAction<boolean>>;
};
export function ArtifactDiagramPanel({
  onVersionSaved,
  closed,
  textContent,
  setSelectedDiagramElements,
  embeddedDiagramRef,
  artifact,
  versions,
  handleSwitchVersion,
  setScopeDiagramSelection,
}: ArtifactDiagramPanelProps) {
  return (
    <EmbeddedDiagramPanel
      ref={embeddedDiagramRef}
      artifact={artifact}
      content={textContent}
      isLatest={
        versions.length === 0 ||
        artifact.artifact_id === [...versions].sort((a, b) => b.version - a.version)[0]?.artifact_id
      }
      readOnly={closed}
      onSaved={(created) => {
        invalidateArtifactDetail(artifact.artifact_id);
        invalidateArtifactDetail(created.artifact_id);
        onVersionSaved?.(created);
      }}
      onSelectVersion={handleSwitchVersion}
      onSelectionChange={(els) => {
        setSelectedDiagramElements(els);
        if (els.length > 0) setScopeDiagramSelection(true);
      }}
    />
  );
}
type MermaidPreviewProps = {
  canInlineVisuals: boolean;
  textContent: string;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  mermaidRef: RefObject<MermaidDiagramHandle | null>;
};
export function MermaidPreview({ canInlineVisuals, textContent, artifact, mermaidRef }: MermaidPreviewProps) {
  return (
    <div style={{ padding: 14 }}>
      {canInlineVisuals ? (
        <RenderErrorBoundary
          resetKey={`${artifact.artifact_id}:${textContent.length}`}
          fallback={
            <pre className="sandbox-source">
              <code>{textContent}</code>
            </pre>
          }
        >
          <MermaidDiagram ref={mermaidRef} code={textContent} title={artifact.title || artifact.name} />
        </RenderErrorBoundary>
      ) : (
        <pre className="sandbox-source">
          <code>{textContent}</code>
        </pre>
      )}
    </div>
  );
}
type HtmlPreviewProps = {
  canInlineVisuals: boolean;
  textContent: string;
  focusAnchor: ReviewAnchor | null;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  comments: ArtifactComment[];
  mode: "html" | "svg";
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  handleClickCommentMark: (commentId: string) => void;
};
export function HtmlPreview({
  canInlineVisuals,
  textContent,
  focusAnchor,
  artifact,
  comments,
  mode,
  onRequestComment,
  handleClickCommentMark,
}: HtmlPreviewProps) {
  return (
    <div style={{ padding: 12, height: "100%" }}>
      {canInlineVisuals ? (
        <SandboxedArtifactFrame
          content={textContent}
          mode={mode === "svg" ? "svg" : "html"}
          title={artifact.title || artifact.name}
          comments={comments}
          focusAnchor={focusAnchor}
          onRequestComment={onRequestComment}
          onClickCommentMark={handleClickCommentMark}
        />
      ) : (
        <pre className="mono">{textContent}</pre>
      )}
    </div>
  );
}
type ImagePreviewProps = {
  blobUrl: string;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
};
export function ImagePreview({ blobUrl, artifact }: ImagePreviewProps) {
  return (
    <div
      style={{
        padding: 16,
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
      }}
    >
      <img
        src={blobUrl}
        alt={artifact.title || artifact.name}
        style={{ maxWidth: "100%", borderRadius: 10, border: "1px solid var(--line)" }}
      />
    </div>
  );
}
type ExtractedTextPreviewProps = {
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  chunks: ChunkRow[];
};
export function ExtractedTextPreview({ artifact, chunks }: ExtractedTextPreviewProps) {
  return (
    <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="safe-note">Showing extracted text passages for this {artifact.kind} file.</div>
      {chunks.map((c) => (
        <div key={c.chunk_id} className="cite-passage">
          <div className="lbl" style={{ marginBottom: 4 }}>
            {c.heading ? <b>{c.heading}</b> : `Section ${c.ord + 1}`}
            {c.page ? ` · Page ${c.page}` : ""}
          </div>
          <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{c.text}</div>
        </div>
      ))}
    </div>
  );
}
type ArtifactPreviewBodyProps = {
  spaceId: string;
  initialPage: number | null;
  highlight: string | null;
  onVersionSaved: ((created: Artifact) => void) | undefined;
  closed: boolean;
  canInlineVisuals: boolean;
  canDiagrams: boolean;
  textContent: string;
  setSelectedDiagramElements: Dispatch<SetStateAction<SelectedDiagramElement[]>>;
  embeddedDiagramRef: RefObject<EmbeddedDiagramPanelHandle | null>;
  focusAnchor: ReviewAnchor | null;
  drawerPreview: ReturnType<typeof useDrawerPreview>;
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  chunks: ChunkRow[];
  comments: ArtifactComment[];
  mode: string;
  chartSpec: ChartSpec | undefined;
  handleSwitchVersion: (nextId: string) => void;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  handleClickCommentMark: (commentId: string) => void;
  setScopeDiagramSelection: Dispatch<SetStateAction<boolean>>;
  mermaidRef: RefObject<MermaidDiagramHandle | null>;
};
type TextPreviewProps = {
  canInlineVisuals: boolean;
  textContent: string;
  comments: ArtifactComment[];
  chartSpec: ChartSpec | undefined;
  onRequestComment: ((anchor: ReviewAnchor) => void) | undefined;
  handleClickCommentMark: (commentId: string) => void;
  selectedCommentId: string | null;
};

function TextPreview({
  canInlineVisuals,
  textContent,
  comments,
  chartSpec,
  onRequestComment,
  handleClickCommentMark,
  selectedCommentId,
}: TextPreviewProps) {
  return (
    <div style={{ padding: 14 }}>
      {canInlineVisuals && chartSpec ? (
        <InlineChart
          spec={chartSpec}
          comments={comments}
          activeCommentId={selectedCommentId}
          onRequestComment={onRequestComment}
          onClickCommentMark={handleClickCommentMark}
        />
      ) : (
        <pre className="mono">{textContent}</pre>
      )}
    </div>
  );
}

type DiagramPreviewProps = { props: ArtifactPreviewBodyProps };

function DiagramPreview({ props }: DiagramPreviewProps) {
  const {
    onVersionSaved,
    closed,
    textContent,
    setSelectedDiagramElements,
    embeddedDiagramRef,
    artifact,
    versions,
    handleSwitchVersion,
    setScopeDiagramSelection,
  } = props;
  return (
    <ArtifactDiagramPanel
      onVersionSaved={onVersionSaved}
      closed={closed}
      textContent={textContent}
      setSelectedDiagramElements={setSelectedDiagramElements}
      embeddedDiagramRef={embeddedDiagramRef}
      artifact={artifact}
      versions={versions}
      handleSwitchVersion={handleSwitchVersion}
      setScopeDiagramSelection={setScopeDiagramSelection}
    />
  );
}

type TextReviewProps = { props: ArtifactPreviewBodyProps; mode: "text" | "markdown" | "csv" | "json" };

function TextReview({ props, mode }: TextReviewProps) {
  const {
    highlight,
    textContent,
    focusAnchor,
    artifact,
    comments,
    onRequestComment,
    handleClickCommentMark,
    drawerPreview,
  } = props;
  const { selectedCommentId, showWordsInstead } = drawerPreview;
  return (
    <TextReviewViewer
      mode={mode}
      content={textContent}
      comments={comments}
      selectedCommentId={selectedCommentId}
      focusAnchor={focusAnchor}
      highlight={mode === "markdown" && highlight ? findable(highlight) : highlight}
      onQuoteMissing={() => showWordsInstead(artifact)}
      onRequestComment={onRequestComment}
      onClickCommentMark={handleClickCommentMark}
    />
  );
}

type PdfReviewProps = { props: ArtifactPreviewBodyProps; showWordsInstead: (art: Artifact) => void };

function PdfReview({ props, showWordsInstead }: PdfReviewProps) {
  const {
    spaceId,
    initialPage,
    highlight,
    focusAnchor,
    artifact,
    comments,
    onRequestComment,
    handleClickCommentMark,
  } = props;
  return (
    <PdfReviewViewer
      blobUrl={api.artifactContentUrl(artifact.artifact_id)}
      spaceId={spaceId}
      artifactId={artifact.artifact_id}
      initialPage={initialPage}
      highlight={highlight && findable(highlight)}
      onQuoteMissing={() => showWordsInstead(artifact)}
      comments={comments}
      focusAnchor={focusAnchor}
      onRequestComment={onRequestComment}
      onClickCommentMark={handleClickCommentMark}
    />
  );
}

export function ArtifactPreviewBody(props: ArtifactPreviewBodyProps) {
  const {
    canInlineVisuals,
    canDiagrams,
    textContent,
    focusAnchor,
    drawerPreview,
    artifact,
    chunks,
    comments,
    mode,
    chartSpec,
    onRequestComment,
    handleClickCommentMark,
    mermaidRef,
  } = props;
  const { blobUrl, selectedCommentId, showWordsInstead, contentLoading } = drawerPreview;

  return (
    <>
      {contentLoading ? (
        <div className="office-loading">
          <span className="dot running" />
          <span>Loading preview…</span>
        </div>
      ) : mode === "chart" ? (
        <TextPreview
          canInlineVisuals={canInlineVisuals}
          textContent={textContent}
          comments={comments}
          chartSpec={chartSpec}
          onRequestComment={onRequestComment}
          handleClickCommentMark={handleClickCommentMark}
          selectedCommentId={selectedCommentId}
        />
      ) : mode === "diagram" ? (
        canDiagrams ? (
          <DiagramPreview props={props} />
        ) : (
          <pre className="mono" style={{ padding: 14 }}>
            {textContent}
          </pre>
        )
      ) : mode === "mermaid" ? (
        <MermaidPreview
          canInlineVisuals={canInlineVisuals}
          textContent={textContent}
          artifact={artifact}
          mermaidRef={mermaidRef}
        />
      ) : mode === "html" || mode === "svg" ? (
        <HtmlPreview
          canInlineVisuals={canInlineVisuals}
          textContent={textContent}
          focusAnchor={focusAnchor}
          artifact={artifact}
          comments={comments}
          mode={mode}
          onRequestComment={onRequestComment}
          handleClickCommentMark={handleClickCommentMark}
        />
      ) : mode === "markdown" || mode === "text" || mode === "json" || mode === "csv" ? (
        <TextReview props={props} mode={mode} />
      ) : mode === "pdf" ? (
        <PdfReview props={props} showWordsInstead={showWordsInstead} />
      ) : mode === "image" && blobUrl ? (
        <ImagePreview blobUrl={blobUrl} artifact={artifact} />
      ) : chunks.length > 0 ? (
        <ExtractedTextPreview artifact={artifact} chunks={chunks} />
      ) : (
        <div style={{ padding: 24, textAlign: "center" }} className="lbl">
          Preview is not available for this file type. Use Download above to open it locally.
        </div>
      )}
    </>
  );
}
