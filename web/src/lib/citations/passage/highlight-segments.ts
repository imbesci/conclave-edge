export type HighlightSeg = { text: string; hit: boolean };
export function segmentsOf(raw: string, ranges: [number, number][]): HighlightSeg[] {
  const out: HighlightSeg[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start < cursor) continue;
    if (start > cursor) out.push({ text: raw.slice(cursor, start), hit: false });
    out.push({ text: raw.slice(start, end), hit: true });
    cursor = end;
  }
  if (cursor < raw.length) out.push({ text: raw.slice(cursor), hit: false });
  return out;
}
