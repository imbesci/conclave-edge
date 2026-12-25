/** Finding quoted words in the text of a PDF page. The page's text comes as many small pieces, and a quote rarely has the
 * same spaces, dashes or quote marks as the page, so both sides are compared without them. */

/** Characters `start` to `end` of the page's text piece number `item`. */
export type TextRange = { item: number; start: number; end: number };

const DASH = /[\u2010-\u2015\u2212\u00ad]/g;
const SINGLE = /[\u2018\u2019\u201a\u2032]/g;
const DOUBLE = /[\u201c\u201d\u201e\u2033]/g;

function plain(ch: string): string {
  return ch.normalize("NFKC").replace(DASH, "-").replace(SINGLE, "'").replace(DOUBLE, '"').toLowerCase().replace(/\s+/g, "");
}

type Flat = { text: string; item: number[]; at: number[] };

function flatten(items: readonly string[]): Flat {
  const item: number[] = [];
  const at: number[] = [];
  let text = "";
  items.forEach((str, i) => {
    for (let c = 0; c < str.length; c++) {
      for (const ch of plain(str[c]!)) {
        text += ch;
        item.push(i);
        at.push(c);
      }
    }
  });
  return { text, item, at };
}

function rangesOf(flat: Flat, from: number, to: number): TextRange[] {
  const out: TextRange[] = [];
  for (let i = from; i < to; i++) {
    const last = out[out.length - 1];
    if (last && last.item === flat.item[i]) last.end = flat.at[i]! + 1;
    else out.push({ item: flat.item[i]!, start: flat.at[i]!, end: flat.at[i]! + 1 });
  }
  return out;
}

/** Every place the words appear, in reading order. */
export function findAll(items: readonly string[], query: string, limit = 500): TextRange[][] {
  const want = plain(query);
  if (!want) return [];
  const flat = flatten(items);
  const out: TextRange[][] = [];
  for (let i = flat.text.indexOf(want); i >= 0 && out.length < limit; i = flat.text.indexOf(want, i + want.length)) {
    out.push(rangesOf(flat, i, i + want.length));
  }
  return out;
}

const words = (s: string): string[] => s.split(/\s+/).map(plain).filter(Boolean);

/** Where a quote stands on the page. When the page has the same words in a slightly different order or form, as tables
 * often do, the closest passage counts if at least three quarters of the quote is in it. */
export function findQuoteRanges(items: readonly string[], quote: string): TextRange[] {
  const exact = findAll(items, quote, 1)[0];
  if (exact) return exact;

  const want = words(quote);
  if (want.length < 3) return [];
  const page: { word: string; item: number; start: number; end: number }[] = [];
  items.forEach((str, item) => {
    for (const m of str.matchAll(/\S+/g)) {
      const word = plain(m[0]);
      if (word) page.push({ word, item, start: m.index, end: m.index + m[0].length });
    }
  });
  const need = new Map<string, number>();
  for (const w of want) need.set(w, (need.get(w) ?? 0) + 1);
  const have = new Map<string, number>();
  let score = 0;
  let best = { score: 0, from: 0 };
  const size = want.length;
  for (let i = 0; i < page.length; i++) {
    const add = page[i]!.word;
    have.set(add, (have.get(add) ?? 0) + 1);
    if (have.get(add)! <= (need.get(add) ?? 0)) score++;
    if (i >= size) {
      const drop = page[i - size]!.word;
      if (have.get(drop)! <= (need.get(drop) ?? 0)) score--;
      have.set(drop, have.get(drop)! - 1);
    }
    if (score > best.score) best = { score, from: Math.max(0, i - size + 1) };
  }
  if (best.score < Math.ceil(size * 0.75)) return [];
  const out: TextRange[] = [];
  for (const w of page.slice(best.from, best.from + size)) {
    const last = out[out.length - 1];
    if (last && last.item === w.item) last.end = w.end;
    else out.push({ item: w.item, start: w.start, end: w.end });
  }
  return out;
}
