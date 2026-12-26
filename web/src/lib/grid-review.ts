/** Working through a review grid answer by answer: what still needs a person, and what a selection in the document means. */

import type { GridCellBrief, GridColumn, GridEvidenceItem, GridRow } from "./grids";

export type CellProofTone = "signed" | "alert" | "warn" | "verified" | "context" | "pending";

export type CellProofInfo = {
  tone: CellProofTone;
  label: string;
  shortLabel: string;
  tip: string;
};

/** Unified calibrated trust summary shared by table cells, CellInspector, and GridReview. */
export function describeCellProof(opts: {
  checkedByPerson?: "correction" | "confirmation" | "";
  createdByName?: string;
  flag?: "" | "rule" | "agent" | "check";
  flagReason?: string;
  error?: string;
  state?: GridCellBrief["state"];
  confidence?: "high" | "medium" | "low" | null;
  stated?: boolean | null;
  hasAnswer?: boolean;
  checkFailed?: boolean;
  hasMissingEvidence?: boolean;
}): CellProofInfo {
  if (opts.checkedByPerson === "correction") {
    return {
      tone: "signed",
      label: opts.createdByName ? `Corrected by ${opts.createdByName}` : "Corrected",
      shortLabel: "Corrected",
      tip: "Corrected by a team member",
    };
  }
  if (opts.checkedByPerson === "confirmation") {
    return {
      tone: "signed",
      label: opts.createdByName ? `Confirmed by ${opts.createdByName}` : "Confirmed",
      shortLabel: "Confirmed",
      tip: "Confirmed by a team member",
    };
  }
  if (opts.flag === "check" || opts.checkFailed || opts.hasMissingEvidence) {
    return {
      tone: "alert",
      label: "Check failed",
      shortLabel: "Check failed",
      tip: opts.flagReason || "Couldn't confirm the quoted words or figure in the document",
    };
  }
  if (opts.error || opts.state === "failed") {
    if (opts.hasAnswer) {
      return {
        tone: "warn",
        label: "Re-ask failed",
        shortLabel: "Re-ask failed",
        tip: opts.error || "Re-asking failed; showing the previous answer",
      };
    }
    return {
      tone: "alert",
      label: "Couldn't answer",
      shortLabel: "Failed",
      tip: opts.error || "Couldn't answer this question for this file",
    };
  }
  if (opts.flag === "rule") {
    return {
      tone: "warn",
      label: "Rule flag",
      shortLabel: "Rule flag",
      tip: opts.flagReason || "Matched a review rule",
    };
  }
  if (opts.flag === "agent" || opts.confidence === "low") {
    return {
      tone: "warn",
      label: "Needs a look",
      shortLabel: "Needs a look",
      tip: opts.flagReason || "Quote or figure needs a quick look in the document",
    };
  }
  if (opts.stated === false) {
    return {
      tone: "context",
      label: "Not found",
      shortLabel: "Not found",
      tip: "The agent looked and didn't find this in the file",
    };
  }
  if (opts.confidence === "high") {
    return {
      tone: "verified",
      label: "Verified",
      shortLabel: "Verified",
      tip: "Verified — quoted passage matched in the document",
    };
  }
  if (opts.confidence === "medium") {
    return {
      tone: "context",
      label: "Check context",
      shortLabel: "Context",
      tip: "Quoted in the document — glance at surrounding context",
    };
  }
  return { tone: "pending", label: "", shortLabel: "", tip: "" };
}

/** A person has confirmed or corrected this answer. */
export const isChecked = (row: GridRow, columnId: string): boolean => Boolean(row.cells[columnId]?.checked_by_person);

/** Nobody has looked at it yet, and there is something to look at. */
export function needsCheck(row: GridRow, columnId: string): boolean {
  const cell = row.cells[columnId];
  return Boolean(cell) && !cell!.checked_by_person && cell!.state !== "queued" && cell!.state !== "running";
}

/** Unchecked cell with a check failure, rule/agent flag, low confidence, or error. */
export function needsAttention(row: GridRow, columnId: string): boolean {
  const cell = row.cells[columnId];
  if (!cell || cell.checked_by_person || cell.state === "queued" || cell.state === "running") return false;
  return Boolean(cell.flag) || Boolean(cell.check_failed) || cell.confidence === "low" || cell.state === "failed" || Boolean(cell.error);
}

/** True when an unchecked, settled cell failed deterministic verification or errored without an answer. */
export function isAlertCell(row: GridRow, columnId: string): boolean {
  const cell = row.cells[columnId];
  if (!cell || cell.checked_by_person || cell.state === "queued" || cell.state === "running") return false;
  if (cell.flag === "check" || cell.check_failed) return true;
  const hasAnswer = cell.stated !== undefined;
  return !hasAnswer && (cell.state === "failed" || Boolean(cell.error));
}

export const checkedCount = (row: GridRow, columns: GridColumn[]): number =>
  columns.filter((c) => isChecked(row, c.column_id)).length;

export const attentionCount = (row: GridRow, columns: GridColumn[]): number =>
  columns.filter((c) => needsAttention(row, c.column_id)).length;

/** The next answer in this file that needs a person, after the given one and then from the top. */
export function nextInFile(row: GridRow, columns: GridColumn[], after: string | null): string | null {
  const from = after ? columns.findIndex((c) => c.column_id === after) : -1;
  const order = [...columns.slice(from + 1), ...columns.slice(0, Math.max(0, from))];
  return order.find((c) => needsCheck(row, c.column_id))?.column_id ?? null;
}

/** The next answer in this file that needs attention (excluding `after`), walking in column order and wrapping. */
export function nextAttentionInFile(row: GridRow, columns: GridColumn[], after: string | null): string | null {
  const from = after ? columns.findIndex((c) => c.column_id === after) : -1;
  const order = [...columns.slice(from + 1), ...columns.slice(0, Math.max(0, from))];
  return order.find((c) => needsAttention(row, c.column_id))?.column_id ?? null;
}

/** Step forward or backward in column order across unchecked items that need attention in this file. */
export function stepAttentionInFile(
  row: GridRow,
  columns: GridColumn[],
  current: string | null,
  dir: 1 | -1,
): string | null {
  const n = columns.length;
  if (n === 0) return null;
  const curIdx = current ? columns.findIndex((c) => c.column_id === current) : -1;
  if (curIdx < 0) {
    const ordered = dir === 1 ? columns : [...columns].reverse();
    return ordered.find((c) => needsAttention(row, c.column_id))?.column_id ?? null;
  }
  for (let offset = 1; offset <= n; offset++) {
    const col = columns[(curIdx + dir * offset + n) % n]!;
    if (needsAttention(row, col.column_id)) return col.column_id;
  }
  return null;
}

/** The next file with something left to check, going around once. */
export function nextFile(rows: GridRow[], columns: GridColumn[], rowId: string): GridRow | null {
  const from = rows.findIndex((r) => r.row_id === rowId);
  const order = [...rows.slice(from + 1), ...rows.slice(0, Math.max(0, from))];
  return order.find((r) => nextInFile(r, columns, null) !== null) ?? null;
}

/** An agent often quotes a table's heading before its row. Start with the passage that has the answer in it. */
export function bestEvidence(evidence: GridEvidenceItem[], display: string): number {
  const flat = (s: string) => s.toLowerCase().replace(/[\s,]/g, "");
  const figure = /\d[\d,.]*/.exec(display)?.[0]?.replace(/[.,]+$/, "");
  const wanted = [display, figure ?? ""].map(flat).filter((w) => w.length > 0);
  for (const w of wanted) {
    const i = evidence.findIndex((e) => !e.missing && flat(e.quote ?? "").includes(w));
    if (i >= 0) return i;
  }
  return Math.max(0, evidence.findIndex((e) => !e.missing));
}

const two = (n: number) => String(n).padStart(2, "0");

/** The answer in words selected in the document, or null when the words only say where the answer is. */
export function valueFromSelection(column: GridColumn, text: string): string | null {
  const said = text.trim();
  switch (column.answer_type) {
    case "number": {
      const m = /(\()?\s*(-|\u2212)?\s*[$€£¥]?\s*(\d[\d,]*(?:\.\d+)?|\.\d+)/.exec(said);
      if (!m) return null;
      const negative = Boolean(m[2]) || (Boolean(m[1]) && /^[^(]*\([^)]*\)/.test(said));
      return `${negative ? "-" : ""}${m[3]!.replace(/,/g, "")}`;
    }
    case "date": {
      const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(said);
      if (iso) return iso[0];
      // Only a written-out month: 03/04/2027 means different days to different people.
      const words =
        /([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i.exec(said) ??
        /(\d{1,2})(?:st|nd|rd|th)?\s+(?:day of\s+)?([a-z]{3,9})\.?,?\s+(\d{4})/i.exec(said);
      if (!words) return null;
      const [day, month] = /^\d/.test(words[1]!) ? [words[1]!, words[2]!] : [words[2]!, words[1]!];
      const at = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(
        month.slice(0, 3).toLowerCase(),
      );
      return at < 0 ? null : `${words[3]}-${two(at + 1)}-${two(Number(day))}`;
    }
    case "yes_no":
      return /^(yes|no)\b/i.test(said) ? (/^y/i.test(said) ? "Yes" : "No") : null;
    case "choice":
      return column.options.find((o) => said.toLowerCase().includes(o.toLowerCase())) ?? null;
    default:
      return said || null;
  }
}

/** The page a short place such as "p. 12" names. */
export function pageOfWhere(where?: string): number | null {
  const m = /^p\.\s*(\d+)$/i.exec((where ?? "").trim());
  return m ? Number(m[1]) : null;
}
