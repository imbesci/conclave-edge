import { ArrowDownUp, MapPin, MessageSquarePlus } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";

import type { ArtifactComment } from "@/lib/api";
import { findQuote } from "@/lib/quote";
import type { CellAnchor, ReviewAnchor, TextAnchor } from "@/lib/review";
import type { QuoteMark } from "@/lib/text-marks";
import { cn } from "@/lib/utils";
import { Markdown } from "../viewers/Markdown";

function colLetter(colIdx: number): string {
  let n = colIdx + 1;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseCsvRows(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === separator) {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const isBlank = (row: string[]) => !row.some((c) => c.trim());

const CSV_SAMPLE_CHARS = 65_536;

function csvSeparator(text: string): string {
  const sample = text.slice(0, CSV_SAMPLE_CHARS);
  const even = (separator: string) => {
    let rows = parseCsvRows(sample, separator).filter((r) => !isBlank(r));
    if (rows.length <= 20 && text.length >= CSV_SAMPLE_CHARS) rows = rows.slice(0, -1);
    rows = rows.slice(0, 20);
    return rows.length > 1 && rows[0]!.length > 1 && rows.every((r) => r.length === rows[0]!.length);
  };
  return even(";") && !even(",") && !even("\t") ? ";" : ",";
}

const CSV_ROWS_SHOWN = 500;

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

type UseTextCommentsOptions = {
  mode: "markdown" | "text" | "json" | "csv";
  content: string;
  selectedCommentId: string | null;
  focusAnchor: ReviewAnchor | null;
  highlight: string | null;
  onQuoteMissing: (() => void) | undefined;
  openComments: ArtifactComment[];
  setSelectionAnchor: Dispatch<SetStateAction<CellAnchor | TextAnchor | null>>;
};

type UseTextMarksOptions = {
  mode: "markdown" | "text" | "json" | "csv";
  content: string;
  selectedCommentId: string | null;
  focusAnchor: ReviewAnchor | null;
  highlight: string | null;
  onQuoteMissing: (() => void) | undefined;
  openComments: ArtifactComment[];
  setSelectionAnchor: Dispatch<SetStateAction<CellAnchor | TextAnchor | null>>;
};

function useTextMarks({
  mode,
  content,
  selectedCommentId,
  focusAnchor,
  highlight,
  onQuoteMissing,
  openComments,
  setSelectionAnchor,
}: UseTextMarksOptions) {
  const missingRef = useRef(onQuoteMissing);
  missingRef.current = onQuoteMissing;
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!containerRef.current) return;
    if (focusAnchor) {
      if (selectedCommentId) {
        const el = containerRef.current.querySelector(`[data-review-cmt="${selectedCommentId}"]`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          return;
        }
      }
      if (focusAnchor.kind === "cell" && focusAnchor.range) {
        const cellRef = String(focusAnchor.range).split(":")[0]!.replace(/\$/g, "").toUpperCase();
        const td = containerRef.current.querySelector(`[data-csv-cell="${cellRef}"]`);
        td?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    if (highlight && mode !== "csv") {
      const el = containerRef.current.querySelector('[data-cite-hit="true"]');
      if (el) el.scrollIntoView({ block: "center" });
      else if (content) missingRef.current?.();
    }
  }, [focusAnchor, selectedCommentId, highlight, mode, content]);
  const handleTextSelection = () => {
    if (mode === "csv") return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString().trim();
    if (text.length < 2 || !containerRef.current) return;
    if (!containerRef.current.contains(sel.anchorNode)) return;
    const quote = text.slice(0, 900);
    const hit = findQuote(content, quote);
    setSelectionAnchor({
      kind: "text",
      quote,
      ...(hit ? { start: hit[0], end: hit[1] } : {}),
    });
  };
  const prettyJson = useMemo(() => {
    if (mode !== "json" || !content) return content;
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return content;
    }
  }, [mode, content]);
  const markedPlainSegments = useMemo(() => {
    if (mode !== "text" && mode !== "json") return null;
    const src = mode === "json" ? prettyJson : content;
    const spans: { start: number; end: number; comment?: ArtifactComment; cited?: boolean }[] = [];
    for (const c of openComments) {
      const quote = typeof c.anchor?.quote === "string" ? c.anchor.quote.trim() : "";
      if (!quote) continue;
      const hit = findQuote(src, quote);
      if (hit && !spans.some((s) => hit[0] < s.end && s.start < hit[1])) {
        spans.push({ start: hit[0], end: hit[1], comment: c });
      }
    }
    const cited = highlight?.trim();
    if (cited) {
      const hit = findQuote(src, cited);
      if (hit && !spans.some((s) => hit[0] < s.end && s.start < hit[1])) {
        spans.push({ start: hit[0], end: hit[1], cited: true });
      }
    }
    spans.sort((a, b) => a.start - b.start);
    const out: (
      | { kind: "plain"; text: string }
      | { kind: "mark"; text: string; comment?: ArtifactComment; cited?: boolean }
    )[] = [];
    let pos = 0;
    for (const sp of spans) {
      if (sp.start > pos) out.push({ kind: "plain", text: src.slice(pos, sp.start) });
      out.push({ kind: "mark", text: src.slice(sp.start, sp.end), comment: sp.comment, cited: sp.cited });
      pos = sp.end;
    }
    if (pos < src.length) out.push({ kind: "plain", text: src.slice(pos) });
    return out;
  }, [mode, content, prettyJson, openComments, highlight]);
  return { containerRef, handleTextSelection, markedPlainSegments };
}

function useTextComments({
  mode,
  content,
  selectedCommentId,
  focusAnchor,
  highlight,
  onQuoteMissing,
  openComments,
  setSelectionAnchor,
}: UseTextCommentsOptions) {
  useEffect(() => {
    setSelectionAnchor(null);
  }, [content, mode]);
  const markdownMarks = useMemo<QuoteMark[]>(() => {
    if (mode !== "markdown") return [];
    const out: QuoteMark[] = openComments
      .filter((c) => typeof c.anchor?.quote === "string" && c.anchor.quote.trim())
      .map((c) => ({
        id: c.comment_id,
        quote: String(c.anchor.quote),
        title: `${c.author_name || c.author}: ${c.body}`,
        active: c.comment_id === selectedCommentId,
      }));
    if (highlight?.trim()) out.push({ id: "cited", quote: highlight, cited: true });
    return out;
  }, [mode, openComments, selectedCommentId, highlight]);
  const { containerRef, handleTextSelection, markedPlainSegments } = useTextMarks({
    mode,
    content,
    selectedCommentId,
    focusAnchor,
    highlight,
    onQuoteMissing,
    openComments,
    setSelectionAnchor,
  });
  const [csvSortCol, setCsvSortCol] = useState<number | null>(null);
  const [csvSortDir, setCsvSortDir] = useState<"asc" | "desc">("asc");
  const csvData = useMemo(() => {
    if (mode !== "csv" || !content) return null;
    const text = content.replace(/^\uFEFF/, "");
    const rows = parseCsvRows(text, csvSeparator(text)).map((cells, i) => ({ rowNo: i + 1, cells }));
    const filled = rows.filter((r) => !isBlank(r.cells));
    if (!filled.length) return null;
    const header = filled[0]!;
    const body = filled.slice(1);
    if (csvSortCol !== null) {
      const col = csvSortCol;
      const dir = csvSortDir === "asc" ? 1 : -1;
      body.sort((a, b) => {
        const av = (a.cells[col] ?? "").trim();
        const bv = (b.cells[col] ?? "").trim();
        const an = Number(av.replace(/[$,%]/g, ""));
        const bn = Number(bv.replace(/[$,%]/g, ""));
        if (Number.isFinite(an) && Number.isFinite(bn) && av !== "" && bv !== "") {
          return (an - bn) * dir;
        }
        return av.localeCompare(bv) * dir;
      });
    }
    return { header, body };
  }, [mode, content, csvSortCol, csvSortDir]);
  const focusRow =
    focusAnchor?.kind === "cell" ? Number(/\d+/.exec(String(focusAnchor.range ?? ""))?.[0] ?? 0) : 0;
  const csvRowsShown = Math.max(
    CSV_ROWS_SHOWN,
    (csvData?.body.findIndex((r) => r.rowNo === focusRow) ?? -1) + 21,
  );
  const csvCommentByCell = useMemo(() => {
    const map = new Map<string, ArtifactComment>();
    for (const c of openComments) {
      if (c.anchor?.kind === "cell" && c.anchor.range) {
        const ref = String(c.anchor.range).split(":")[0]!.toUpperCase();
        if (!map.has(ref)) map.set(ref, c);
      }
    }
    return map;
  }, [openComments]);
  return {
    markdownMarks,
    containerRef,
    handleTextSelection,
    markedPlainSegments,
    csvSortCol,
    setCsvSortCol,
    setCsvSortDir,
    csvData,
    csvRowsShown,
    csvCommentByCell,
  };
}

type CsvTableProps = {
  focusAnchor: ReviewAnchor | null;
  highlight: string | null;
  onClickCommentMark: (commentId: string) => void;
  setSelectionAnchor: Dispatch<SetStateAction<CellAnchor | TextAnchor | null>>;
  textComments: ReturnType<typeof useTextComments>;
  csvData: { header: { rowNo: number; cells: string[] }; body: { rowNo: number; cells: string[] }[] };
};

function CsvTable({
  focusAnchor,
  highlight,
  onClickCommentMark,
  setSelectionAnchor,
  textComments,
  csvData,
}: CsvTableProps) {
  const { csvSortCol, setCsvSortCol, setCsvSortDir, csvRowsShown, csvCommentByCell } = textComments;

  return (
    <table className="md-table data-table">
      <thead>
        <tr>
          <th className="lbl" style={{ width: 32 }}>
            #
          </th>
          {csvData.header.cells.map((col, idx) => (
            <th key={idx}>
              <button
                type="button"
                className="link-btn"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontWeight: 600,
                  color: "inherit",
                }}
                onClick={() => {
                  if (csvSortCol === idx) {
                    setCsvSortDir((d) => (d === "asc" ? "desc" : "asc"));
                  } else {
                    setCsvSortCol(idx);
                    setCsvSortDir("asc");
                  }
                }}
              >
                {colLetter(idx)} · {col}
                <ArrowDownUp size={11} />
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {csvData.body.slice(0, csvRowsShown).map((row) => (
          <tr key={row.rowNo}>
            <td className="lbl">{row.rowNo}</td>
            {csvData.header.cells.map((_, ci) => {
              const ref = `${colLetter(ci)}${row.rowNo}`;
              const val = row.cells[ci] ?? "";
              const cmt = csvCommentByCell.get(ref);
              const isFocusedCell =
                focusAnchor?.kind === "cell" &&
                typeof focusAnchor.range === "string" &&
                focusAnchor.range.split(":")[0]!.replace(/\$/g, "").toUpperCase() === ref;
              return (
                <td
                  key={ci}
                  data-csv-cell={ref}
                  data-review-cmt={cmt?.comment_id}
                  className={cn(
                    (cmt || isFocusedCell) && "review-commented-cell",
                    isFocusedCell && Boolean(highlight) && "is-cited-cell",
                  )}
                  style={{
                    cursor: "pointer",
                    ...(isFocusedCell ? { outline: "2px solid var(--brand-accent)", outlineOffset: -2 } : {}),
                  }}
                  title={cmt ? `${cmt.author_name || cmt.author}: ${cmt.body}` : `Click to comment on ${ref}`}
                  onClick={() => {
                    if (cmt) onClickCommentMark(cmt.comment_id);
                    setSelectionAnchor({
                      kind: "cell",
                      range: ref,
                      ...(val.trim() ? { quote: val.trim() } : {}),
                    });
                  }}
                >
                  {val}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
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
    </div>
  );
}
