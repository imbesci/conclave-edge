export const isTableRow = (line: string) =>
  line.includes(" | ") || /^\|.*\|$/.test(line) || line.split("\t").length > 2;
export function rowCells(line: string): string[] {
  if (line.includes("\t") && !line.includes(" | ")) return line.split("\t").map((c) => c.trim());
  const inside = /^\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1) : line;
  return inside.split("|").map((c) => c.trim());
}
