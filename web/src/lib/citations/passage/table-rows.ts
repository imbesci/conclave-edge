import { MAX_PASSAGE_SCAN_CHARS } from "@/lib/citations/passage/scan-limit";
import { MONTH } from "@/lib/citations/passage/numbers";
import { rowCells } from "./row-cells";
import { isTableRow } from "@/lib/citations/passage/row-cells";

const FIGURE =
  /^(?:[$€£¥([+–−-]*\d[\d.,]*(?:%|x|bps|[kmb]n?)?[)\]%x*†‡]*|[$€£¥]?[-–—−]+|n\/?[am]\.?|nmf?|nil|[a-z]{1,7}\+\d+)$/i;
const PERIOD = new RegExp(
  `^(?:(?:fy|cy|q[1-4]|h[12]|[1-4]q|[12]h)['’]?(?:\\d\\d){0,2}[aefbp]?|(?:19|20)\\d\\d[aefbp]?|ltm|ttm|ytd|ntm|${MONTH})$`,
  "i",
);
const PERIOD_START = /^(?:q[1-4]|h[12]|fy|cy)$/i;
const SIGN = /^[$€£¥(]+$/;
const CLOSE = /^(?:[)%x*]+|bps)$/i;
const OPEN_ENDED =
  /(?:^|\s)(?:was|were|is|are|of|to|from|at|in|by|and|or|the|a|an|than|about|approximately|with|on|for|over|under|between|reached|totaled|totalled|versus|vs\.?)$/;
type FigureRow = { cells: string[]; sure: boolean };
function figureRow(line: string): FigureRow | null {
  const text = line.trim();
  if (!text || text.length > 400 || !/\d/.test(text) || /[;:]$|[a-z)]\.$/i.test(text)) return null;
  const cells: { text: string; figure: boolean }[] = [];
  const words = [...text.matchAll(/\S+/g)];
  let sign = "";
  let end = 0;
  for (const m of words) {
    const w = m[0];
    const gap = m.index - end;
    end = m.index + w.length;
    const last = cells[cells.length - 1];
    if (SIGN.test(w)) sign += w;
    else if (CLOSE.test(w) && last?.figure) last.text += w;
    else if (sign || FIGURE.test(w) || PERIOD.test(w)) {
      if (
        last?.figure &&
        gap < 2 &&
        !sign &&
        PERIOD_START.test(last.text) &&
        /^(?:19|20)\d\d[aefbp]?$/i.test(w) &&
        !PERIOD_START.test(cells[cells.length - 2]?.text ?? "")
      )
        last.text += ` ${w}`;
      else if (
        last?.figure &&
        gap < 2 &&
        !sign &&
        /[a-z]\.?(?: \d{1,2},?)?$/i.test(last.text) &&
        new RegExp(`^${MONTH}`, "i").test(last.text)
      )
        last.text += ` ${w}`;
      else cells.push({ text: sign + w, figure: true });
      sign = "";
    } else if (last && !last.figure && gap < 2) last.text += ` ${w}`;
    else cells.push({ text: w, figure: false });
  }
  let trailing = 0;
  while (trailing < cells.length && cells[cells.length - 1 - trailing]!.figure) trailing++;
  if (!trailing) return null;
  const label = cells
    .slice(0, cells.length - trailing)
    .map((c) => c.text)
    .join(" ");
  if (
    label.split(" ").length > 14 ||
    /[a-z)][.;!?] |[A-Za-z]{4,}[.;!?] [A-Z]/.test(label) ||
    OPEN_ENDED.test(label)
  )
    return null;
  const wide = /\S\s{2,}[^a-z\s]/i.test(text);
  if (
    trailing < 2 &&
    !wide &&
    (!/^[A-Z(]/.test(label) ||
      new RegExp(`^(?:${PERIOD.source.slice(1, -1)})`, "i").test(cells[cells.length - 1]!.text))
  )
    return null;
  return { cells: cells.map((c) => c.text), sure: trailing >= 2 || wide };
}

export function tableRows(raw: string): Map<number, string[]> {
  const out = new Map<number, string[]>();
  const loose: { at: number; row: FigureRow | null }[] = [];
  let at = 0;
  for (const line of raw.slice(0, MAX_PASSAGE_SCAN_CHARS).split("\n")) {
    if (isTableRow(line)) out.set(at, rowCells(line));
    else if (line.trim()) loose.push({ at, row: figureRow(line) });
    at += line.length + 1;
  }
  loose.forEach(({ at: from, row }, i) => {
    if (row && (row.sure || loose[i - 1]?.row || loose[i + 1]?.row)) out.set(from, row.cells);
  });
  return out;
}

export function stackedRows(
  raw: string,
  [from, to]: [number, number],
): { at: [number, number]; cells: string[] }[] {
  const lines = [...raw.slice(from, to).matchAll(/[^\n]+/g)].map((m) => ({
    at: from + m.index,
    text: m[0].trim(),
    end: from + m.index + m[0].length,
  }));
  const out: { at: [number, number]; cells: string[] }[] = [];
  for (let i = 1; i < lines.length; i++) {
    let end = i;
    while (end < lines.length && FIGURE.test(lines[end]!.text)) end++;
    if (end - i > 1)
      out.push({
        at: [lines[i - 1]!.at, lines[end - 1]!.end],
        cells: lines.slice(i - 1, end).map((l) => l.text),
      });
    if (end > i) i = end;
  }
  return out;
}
