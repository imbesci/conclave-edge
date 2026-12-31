import type { ReviewAnchor, CellAnchor, TextAnchor } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { ArrowDownUp } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { useTextComments } from "./useTextComments";

export function colLetter(colIdx: number): string {
  let n = colIdx + 1;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
type CsvTableProps = {
  focusAnchor: ReviewAnchor | null;
  highlight: string | null;
  onClickCommentMark: (commentId: string) => void;
  setSelectionAnchor: Dispatch<SetStateAction<CellAnchor | TextAnchor | null>>;
  textComments: ReturnType<typeof useTextComments>;
  csvData: { header: { rowNo: number; cells: string[] }; body: { rowNo: number; cells: string[] }[] };
};
export function CsvTable({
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
