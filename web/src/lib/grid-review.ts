/** Working through a review grid answer by answer: what still needs a person, and what a selection in the document means. */

import type { GridColumn, GridEvidenceItem, GridRow } from "./grids";

/** A person has confirmed or corrected this answer. */
export const isChecked = (row: GridRow, columnId: string): boolean => Boolean(row.cells[columnId]?.checked_by_person);

/** Nobody has looked at it yet, and there is something to look at. */
export function needsCheck(row: GridRow, columnId: string): boolean {
  const cell = row.cells[columnId];
  return Boolean(cell) && !cell!.checked_by_person && cell!.state !== "queued" && cell!.state !== "running";
}

export const checkedCount = (row: GridRow, columns: GridColumn[]): number =>
  columns.filter((c) => isChecked(row, c.column_id)).length;

/** The next answer in this file that needs a person, after the given one and then from the top. */
export function nextInFile(row: GridRow, columns: GridColumn[], after: string | null): string | null {
  const from = after ? columns.findIndex((c) => c.column_id === after) : -1;
  const order = [...columns.slice(from + 1), ...columns.slice(0, Math.max(0, from))];
  return order.find((c) => needsCheck(row, c.column_id))?.column_id ?? null;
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
