import { ArrowDownUp, MapPin, MessageSquarePlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ArtifactComment } from "@/lib/api";
import { findQuote } from "@/lib/quote";
import type { CellAnchor, ReviewAnchor, TextAnchor } from "@/lib/review";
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

function parseCsvRows(text: string): string[][] {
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
    } else if (ch === ",") {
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
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

type TextReviewViewerProps = {
  mode: "markdown" | "text" | "json" | "csv";
  content: string;
  comments: ArtifactComment[];
  selectedCommentId: string | null;
  focusAnchor: ReviewAnchor | null;
  highlight?: string | null;
  onRequestComment: (anchor: TextAnchor | CellAnchor) => void;
  onClickCommentMark: (commentId: string) => void;
};

export function TextReviewViewer({
  mode,
  content,
  comments,
  selectedCommentId,
  focusAnchor,
  highlight = null,
  onRequestComment,
  onClickCommentMark,
}: TextReviewViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectionAnchor, setSelectionAnchor] = useState<TextAnchor | CellAnchor | null>(null);
  const [csvSortCol, setCsvSortCol] = useState<number | null>(null);
  const [csvSortDir, setCsvSortDir] = useState<"asc" | "desc">("asc");

  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );

  // Clear selection when content changes
  useEffect(() => {
    setSelectionAnchor(null);
  }, [content, mode]);

  // Highlight text quotes inside rendered Markdown DOM & scroll to focused comment or cited quote
  useEffect(() => {
    if (mode !== "markdown" || !containerRef.current) return;
    const root = containerRef.current;
    // Remove any previous highlight spans cleanly
    for (const el of Array.from(root.querySelectorAll("mark[data-review-cmt], mark[data-cite-hit]"))) {
      const parent = el.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(el.textContent ?? ""), el);
        parent.normalize();
      }
    }
    const quoteComments = openComments.filter((c) => typeof c.anchor?.quote === "string" && c.anchor.quote.trim().length >= 2);
    for (const c of quoteComments) {
      const quote = String(c.anchor.quote).trim();
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const textNode = node as Text;
        if (textNode.parentElement?.closest("mark[data-review-cmt], mark[data-cite-hit], pre, code")) continue;
        const hit = findQuote(textNode.data, quote);
        if (hit) {
          const [start, end] = hit;
          const after = textNode.splitText(end);
          const mid = textNode.splitText(start);
          const mark = document.createElement("mark");
          mark.className = cn("review-mark", selectedCommentId === c.comment_id && "is-active");
          mark.setAttribute("data-review-cmt", c.comment_id);
          mark.title = `${c.author_name || c.author}: ${c.body}`;
          mark.textContent = mid.data;
          mark.addEventListener("click", (ev) => {
            ev.stopPropagation();
            onClickCommentMark(c.comment_id);
          });
          mid.parentNode?.replaceChild(mark, mid);
          void after;
          break;
        }
      }
    }
    const cited = highlight?.trim();
    if (cited && cited.length >= 2) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const textNode = node as Text;
        if (textNode.parentElement?.closest("mark[data-review-cmt], mark[data-cite-hit]")) continue;
        const hit = findQuote(textNode.data, cited);
        if (hit) {
          const [start, end] = hit;
          const after = textNode.splitText(end);
          const mid = textNode.splitText(start);
          const mark = document.createElement("mark");
          mark.className = "review-mark is-active";
          mark.setAttribute("data-cite-hit", "true");
          mark.textContent = mid.data;
          mid.parentNode?.replaceChild(mark, mid);
          mark.scrollIntoView({ behavior: "smooth", block: "center" });
          void after;
          break;
        }
      }
    }
  }, [mode, content, openComments, selectedCommentId, highlight, onClickCommentMark]);

  // Scroll to focused comment mark, CSV cell, or cited passage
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
    if (highlight && (mode === "text" || mode === "json")) {
      const el = containerRef.current.querySelector('[data-cite-hit="true"]');
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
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

  // For plain text / JSON, segment text with clickable highlight marks and cited-quote mark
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

  const csvData = useMemo(() => {
    if (mode !== "csv" || !content) return null;
    const rows = parseCsvRows(content);
    if (!rows.length) return null;
    const header = rows[0]!;
    const body = rows.slice(1).map((r, i) => ({ rowNo: i + 2, cells: r }));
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

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      {selectionAnchor && (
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
        onMouseUp={handleTextSelection}
        onKeyUp={handleTextSelection}
        style={{ flex: 1, overflow: "auto" }}
      >
        {mode === "markdown" && (
          <div style={{ padding: "14px 18px" }}>
            <Markdown content={content} />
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
            <table className="md-table data-table">
              <thead>
                <tr>
                  <th className="lbl" style={{ width: 32 }}>#</th>
                  {csvData.header.map((col, idx) => (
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
                {csvData.body.slice(0, 500).map((row) => (
                  <tr key={row.rowNo}>
                    <td className="lbl">{row.rowNo}</td>
                    {csvData.header.map((_, ci) => {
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
                          className={cn((cmt || isFocusedCell) && "review-commented-cell")}
                          style={{
                            cursor: "pointer",
                            ...(isFocusedCell ? { outline: "2px solid var(--brand-accent)", outlineOffset: -2 } : {}),
                          }}
                          title={cmt ? `${cmt.author_name || cmt.author}: ${cmt.body}` : `Click to comment on ${ref}`}
                          onClick={() => {
                            if (cmt) onClickCommentMark(cmt.comment_id);
                            setSelectionAnchor({ kind: "cell", range: ref, ...(val.trim() ? { quote: val.trim() } : {}) });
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
            {csvData.body.length > 500 && (
              <div className="lbl" style={{ marginTop: 8 }}>
                Showing first 500 of {csvData.body.length} rows. Download CSV for full data.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
