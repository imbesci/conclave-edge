import { MapPin, MessageSquarePlus } from "lucide-react";
import { type Dispatch, type RefObject, type SetStateAction, useMemo, useState } from "react";

import type { ArtifactComment } from "@/lib/api";
import type { CellAnchor, ReviewAnchor, TextAnchor } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { Markdown } from "../../viewers/markdown/Markdown";
import { CsvTable } from "./CsvTable";
import { useTextComments } from "./useTextComments";
import type { QuoteMark } from "@/lib/citations/text-marks";

type TextReviewViewerProps = {
  mode: "markdown" | "text" | "json" | "csv";
  content: string;
  comments: ArtifactComment[];
  selectedCommentId: string | null;
  focusAnchor: ReviewAnchor | null;
  highlight?: string | null;
  onQuoteMissing?: () => void;
  onRequestComment?: (anchor: TextAnchor | CellAnchor) => void;
  onClickCommentMark: (commentId: string) => void;
};

type TextReviewBodyProps = {
  mode: "markdown" | "text" | "json" | "csv";
  content: string;
  selectedCommentId: string | null;
  focusAnchor: ReviewAnchor | null;
  highlight: string | null;
  onClickCommentMark: (commentId: string) => void;
  setSelectionAnchor: Dispatch<SetStateAction<CellAnchor | TextAnchor | null>>;
  textComments: ReturnType<typeof useTextComments>;
  markdownMarks: QuoteMark[];
  containerRef: RefObject<HTMLDivElement | null>;
  handleTextSelection: () => void;
  markedPlainSegments:
    | (
        | { kind: "plain"; text: string }
        | { kind: "mark"; text: string; comment?: ArtifactComment; cited?: boolean }
      )[]
    | null;
  csvData: { header: { rowNo: number; cells: string[] }; body: { rowNo: number; cells: string[] }[] } | null;
  csvRowsShown: number;
};

function TextReviewBody({
  mode,
  content,
  selectedCommentId,
  focusAnchor,
  highlight,
  onClickCommentMark,
  setSelectionAnchor,
  textComments,
  markdownMarks,
  containerRef,
  handleTextSelection,
  markedPlainSegments,
  csvData,
  csvRowsShown,
}: TextReviewBodyProps) {
  return (
    <div
      ref={containerRef}
      onClick={(e) => {
        const id =
          mode === "markdown" &&
          (e.target as HTMLElement).closest("[data-review-cmt]")?.getAttribute("data-review-cmt");
        if (id) onClickCommentMark(id);
      }}
      onMouseUp={handleTextSelection}
      onKeyUp={handleTextSelection}
      style={{ flex: 1, overflow: "auto" }}
    >
      {mode === "markdown" && (
        <div style={{ padding: "14px 18px" }}>
          <Markdown content={content} marks={markdownMarks} />
        </div>
      )}

      {(mode === "text" || mode === "json") && (
        <pre className="mono" style={{ padding: 14, margin: 0, whiteSpace: "pre-wrap" }}>
          {markedPlainSegments?.map((seg, i) =>
            seg.kind === "plain" ? (
              <span key={i}>{seg.text}</span>
            ) : seg.cited ? (
              <mark key={i} data-cite-hit="true" className="review-mark is-active">
                {seg.text}
              </mark>
            ) : (
              <mark
                key={i}
                data-review-cmt={seg.comment!.comment_id}
                className={cn("review-mark", selectedCommentId === seg.comment!.comment_id && "is-active")}
                title={`${seg.comment!.author_name || seg.comment!.author}: ${seg.comment!.body}`}
                onClick={() => onClickCommentMark(seg.comment!.comment_id)}
              >
                {seg.text}
              </mark>
            ),
          )}
        </pre>
      )}

      {mode === "csv" && csvData && (
        <div style={{ padding: 12, overflowX: "auto" }}>
          <div className="lbl" style={{ marginBottom: 6, fontSize: 11.5 }}>
            Click any cell to comment on it.
          </div>
          <CsvTable
            focusAnchor={focusAnchor}
            highlight={highlight}
            onClickCommentMark={onClickCommentMark}
            setSelectionAnchor={setSelectionAnchor}
            textComments={textComments}
            csvData={csvData}
          />
          {csvData.body.length > csvRowsShown && (
            <div className="lbl" style={{ marginTop: 8 }}>
              Showing the first {csvRowsShown.toLocaleString()} of {csvData.body.length.toLocaleString()}{" "}
              rows. Download CSV for full data.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TextReviewViewer({
  mode,
  content,
  comments,
  selectedCommentId,
  focusAnchor,
  highlight = null,
  onQuoteMissing,
  onRequestComment,
  onClickCommentMark,
}: TextReviewViewerProps) {
  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const [selectionAnchor, setSelectionAnchor] = useState<TextAnchor | CellAnchor | null>(null);
  const textComments = useTextComments({
    mode,
    content,
    selectedCommentId,
    focusAnchor,
    highlight,
    onQuoteMissing,
    openComments,
    setSelectionAnchor,
  });
  const { markdownMarks, containerRef, handleTextSelection, markedPlainSegments, csvData, csvRowsShown } =
    textComments;
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {onRequestComment && selectionAnchor && (
        <div className="review-select-bar" data-testid="text-selection-comment-bar">
          <span className="review-anchor-pill">
            <MapPin size={11} />
            {selectionAnchor.kind === "cell"
              ? `${selectionAnchor.range}${selectionAnchor.quote ? ` · ${selectionAnchor.quote.slice(0, 40)}` : ""}`
              : `“${selectionAnchor.quote.slice(0, 70)}”`}
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn primary small"
              onClick={() => {
                onRequestComment(selectionAnchor);
                setSelectionAnchor(null);
              }}
            >
              <MessageSquarePlus size={12} />
              Comment
            </button>
            <button type="button" className="btn small" onClick={() => setSelectionAnchor(null)}>
              Clear
            </button>
          </div>
        </div>
      )}

      <TextReviewBody
        mode={mode}
        content={content}
        selectedCommentId={selectedCommentId}
        focusAnchor={focusAnchor}
        highlight={highlight}
        onClickCommentMark={onClickCommentMark}
        setSelectionAnchor={setSelectionAnchor}
        textComments={textComments}
        markdownMarks={markdownMarks}
        containerRef={containerRef}
        handleTextSelection={handleTextSelection}
        markedPlainSegments={markedPlainSegments}
        csvData={csvData}
        csvRowsShown={csvRowsShown}
      />
    </div>
  );
}
