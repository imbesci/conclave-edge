import { findQuote } from "../citations/quote";
import type { DocumentBlock } from "../review/review-types";

export function findable(quote: string): string {
  return quote
    .replace(/(?:^|\s)(?:\||#{1,6}|[-*+>])(?=\s|$)/g, " ")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const rowKey = (ref: string) => /^(t\d+r\d+)c\d+/.exec(ref)?.[1] ?? null;

export function rowTexts(blocks: DocumentBlock[], block: DocumentBlock): string[] {
  const key = rowKey(block.ref);
  return key ? blocks.filter((b) => rowKey(b.ref) === key).map((b) => b.text) : [];
}

export function blockWithQuote(blocks: DocumentBlock[], quote: string): DocumentBlock | undefined {
  const words = findable(quote);
  const holds = blocks.find((b) => findQuote(b.text, words));
  if (holds) return holds;
  if (quote.includes(" | ")) {
    const cells = new Set(quote.split("|").map(plain).filter(Boolean));
    const rows = new Map<string, { first: DocumentBlock; hits: Set<string>; other: number }>();
    for (const b of blocks) {
      const key = rowKey(b.ref);
      if (!key) continue;
      const row = rows.get(key) ?? { first: b, hits: new Set<string>(), other: 0 };
      if (cells.has(plain(b.text))) row.hits.add(plain(b.text));
      else row.other++;
      rows.set(key, row);
    }
    const ranked = [...rows.values()]
      .filter((r) => r.hits.size >= 2)
      .sort((a, b) => b.hits.size - a.hits.size || a.other - b.other);
    const [top, next] = ranked;
    return top && !(next && next.hits.size === top.hits.size && next.other === top.other)
      ? top.first
      : undefined;
  }
  return blocks
    .filter((b) => b.text.trim().length >= 6 && findQuote(quote, b.text))
    .sort((a, b) => b.text.length - a.text.length)[0];
}
