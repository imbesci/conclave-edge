/** A formula cut into plain text and the cells it names, so each can be shown and followed. */
export type FormulaPart = { text: string; ref?: { sheet?: string; range: string } };

const TOKEN =
  /"(?:[^"]|"")*"|(?:('(?:[^']|'')+'|[A-Za-z_\u00c0-\uffff][\w.\u00c0-\uffff]*)!)?(\$?[A-Za-z]{1,3}\$?[1-9]\d*(?::\$?[A-Za-z]{1,3}\$?[1-9]\d*)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3})(?![\w.(!])/g;

export function formulaParts(formula: string): FormulaPart[] {
  const parts: FormulaPart[] = [];
  let at = 0;
  for (const m of formula.matchAll(TOKEN)) {
    // Inside quotes, in the middle of a name, or in another workbook: nothing here to go to.
    if (!m[2] || /[\w.\]'$:]/.test(formula[m.index - 1] ?? "")) continue;
    if (m.index > at) parts.push({ text: formula.slice(at, m.index) });
    const sheet = m[1]?.startsWith("'") ? m[1].slice(1, -1).replace(/''/g, "'") : m[1];
    parts.push({ text: m[0], ref: { ...(sheet ? { sheet } : {}), range: m[2].replace(/\$/g, "").toUpperCase() } });
    at = m.index + m[0].length;
  }
  if (at < formula.length) parts.push({ text: formula.slice(at) });
  return parts;
}

export type SelectionSum = { count: number; numbers: number; sum: number; average: number };

/** What Excel shows in its corner for several cells. Dates and texts are counted, not added up. */
export function sumUp(cells: { raw: unknown; isDate: boolean }[]): SelectionSum | null {
  const filled = cells.filter((c) => c.raw !== null && c.raw !== "");
  if (filled.length < 2) return null;
  const numbers = filled.flatMap((c) => (typeof c.raw === "number" && !c.isDate ? [c.raw] : []));
  const sum = numbers.reduce((a, b) => a + b, 0);
  return { count: filled.length, numbers: numbers.length, sum, average: numbers.length ? sum / numbers.length : 0 };
}
