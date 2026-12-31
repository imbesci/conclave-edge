import type { ArtifactComment } from "@/lib/api";
import type { ReviewAnchor, CellAnchor, TextAnchor } from "@/lib/review/review-types";
import type { QuoteMark } from "@/lib/citations/text-marks";
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useTextMarks } from "./useTextMarks";

export function parseCsvRows(text: string, separator: string): string[][] {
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
export const isBlank = (row: string[]) => !row.some((c) => c.trim());
const CSV_SAMPLE_CHARS = 65536;
export function csvSeparator(text: string): string {
  const sample = text.slice(0, CSV_SAMPLE_CHARS);
  const even = (separator: string) => {
    let rows = parseCsvRows(sample, separator).filter((r) => !isBlank(r));
    if (rows.length <= 20 && text.length >= CSV_SAMPLE_CHARS) rows = rows.slice(0, -1);
    rows = rows.slice(0, 20);
    return rows.length > 1 && rows[0]!.length > 1 && rows.every((r) => r.length === rows[0]!.length);
  };
  return even(";") && !even(",") && !even("\t") ? ";" : ",";
}
export const CSV_ROWS_SHOWN = 500;
export type UseTextCommentsOptions = {
  mode: "markdown" | "text" | "json" | "csv";
  content: string;
  selectedCommentId: string | null;
  focusAnchor: ReviewAnchor | null;
  highlight: string | null;
  onQuoteMissing: (() => void) | undefined;
  openComments: ArtifactComment[];
  setSelectionAnchor: Dispatch<SetStateAction<CellAnchor | TextAnchor | null>>;
};
export function useTextComments({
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
