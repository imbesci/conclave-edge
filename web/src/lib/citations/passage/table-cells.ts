import { claimNumbers, sameNumber } from "@/lib/citations/passage/claim-numbers";
import { extractNumericSignals } from "@/lib/citations/passage/numbers";
import { isTableRow } from "./row-cells";
import { tokenizeWords } from "@/lib/citations/passage/words";
import { rowCells } from "@/lib/citations/passage/row-cells";

function lineAt(raw: string, at: number): string {
  const end = raw.indexOf("\n", at);
  return raw.slice(raw.lastIndexOf("\n", at - 1) + 1, end < 0 ? raw.length : end);
}

function headingScore(claim: string, heading: string): number {
  const said = tokenizeWords(claim).stemmed;
  const when = extractNumericSignals(claim).years;
  const own = extractNumericSignals(heading).years;
  return (
    [...tokenizeWords(heading).stemmed].filter((w) => said.has(w)).length +
    [...own].filter((y) => when.has(y)).length
  );
}

export function claimCell(claim: string, line: string, headings: string[] = []): number {
  return cellOf(claim, rowCells(line), headings);
}
function cellOf(claim: string, cells: string[], headings: string[]): number {
  const nums = claimNumbers(claim);
  const hits = cells.flatMap((c, i) =>
    nums.some((n) => sameNumber(n, c)) ? [{ i, score: headingScore(claim, headings[i] ?? "") }] : [],
  );
  if (hits.length < 2) return hits[0]?.i ?? -1;
  hits.sort((a, b) => b.score - a.score);
  return hits[0]!.score > hits[1]!.score ? hits[0]!.i : -1;
}

export function cellAt(raw: string, at: number, claim?: string | null): { col: number; cells: number } {
  const line = lineAt(raw, at);
  const above = raw
    .slice(0, raw.lastIndexOf("\n", at - 1) + 1)
    .split("\n")
    .slice(0, -1);
  let headings: string[] = [];
  for (let i = above.length - 1; i >= 0 && isTableRow(above[i]!); i--) headings = rowCells(above[i]!);
  return { col: claim ? claimCell(claim, line, headings) : -1, cells: rowCells(line).length };
}

export function headingOf(claim: string, cells: string[], columns: string[]): string {
  const shift = columns.length - cells.length;
  return (
    columns[
      cellOf(
        claim,
        cells,
        cells.map((_, i) => columns[i + shift] ?? ""),
      ) + shift
    ] ?? ""
  );
}
