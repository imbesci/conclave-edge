/** Marks quoted words in a page someone else draws, such as a Word page, without touching its elements. */

import { findQuote } from "./quote";

const NAME = "cited-words";

type Painter = { highlights?: Map<string, unknown> & { delete: (k: string) => boolean } };

/** The words in `el` as a range, or null. Text can be split over many elements, as every run of a line is one. */
export function wordsIn(el: Element, words: string): Range | null {
  const nodes: { node: Text; from: number }[] = [];
  let text = "";
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    nodes.push({ node: n, from: text.length });
    text += n.data;
  }
  const hit = findQuote(text, words);
  if (!hit) return null;
  const at = (i: number) => {
    const last = nodes.findLast((x) => x.from <= i)!;
    return [last.node, Math.min(i - last.from, last.node.length)] as const;
  };
  const range = document.createRange();
  range.setStart(...at(hit[0]));
  const [endNode, endAt] = at(hit[1] - 1);
  range.setEnd(endNode, endAt + 1);
  return range;
}

/** Shows the range marked, in place of the one marked before. Browsers that can't draw it still land on the right place. */
export function paintWords(range: Range | null): void {
  const all = (globalThis.CSS as unknown as Painter | undefined)?.highlights;
  const Highlight = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!all || !Highlight) return;
  if (range) all.set(NAME, new Highlight(range));
  else all.delete(NAME);
}

/** The table row around `el`, when the words run over several of its cells. */
function rowOf(el: Element, words: string): Range | null {
  const row = el.closest("tr");
  const cells = [...(row?.cells ?? [])].map((c) => (c.textContent ?? "").trim()).filter(Boolean);
  if (!row || cells.filter((c) => findQuote(words, c)).length < 2) return null;
  const range = document.createRange();
  range.selectNodeContents(row);
  return range;
}

const frame = () => new Promise((done) => setTimeout(done, 60));

/**
 * Scrolls a Word file, shown in `view`, to a paragraph and marks the words in it. Only the pages near the screen exist, so this goes to where
 * the paragraph should be and corrects itself by the paragraphs it finds there. `node` counts the paragraphs and tables of
 * the document; for text in a table it is the paragraph before the table, and the words are looked for from there.
 */
export async function goToWords(
  view: HTMLElement,
  at: { node: number; share: number; block: string; words: string; exact: boolean; row?: string[] },
  stopped: () => boolean,
): Promise<boolean> {
  const paragraphs = () => [...view.querySelectorAll<HTMLElement>("[data-docx-paragraph-host]")];
  const nodeOf = (p: HTMLElement) => Number(p.dataset["docxParagraphNodeIndex"] ?? NaN);
  const find = (): HTMLElement | undefined => {
    const shown = paragraphs();
    if (at.exact) return shown.find((p) => nodeOf(p) === at.node && !p.closest("table"));
    const start = shown.findIndex((p) => nodeOf(p) >= at.node);
    // The same words can be in several rows, so the row must hold all of its cells.
    const inRow = (p: HTMLElement) => {
      const text = p.closest("tr")?.textContent ?? "";
      return !at.row?.length || at.row.every((c) => findQuote(text, c.slice(0, 160)) || c.trim().length < 2);
    };
    return start < 0 ? undefined : shown.slice(start).find((p) => findQuote(p.textContent ?? "", at.block.slice(0, 160)) && inRow(p));
  };
  let found = find();
  if (!found) view.scrollTop = at.share * view.scrollHeight - view.clientHeight / 2;
  for (let tries = 0; !found && tries < 60; tries++) {
    await frame();
    if (stopped()) return false;
    found = find();
    if (found) break;
    const nodes = paragraphs().map(nodeOf).filter(Number.isFinite);
    if (!nodes.length || tries % 2) continue; // new pages are still being drawn
    const was = view.scrollTop;
    view.scrollTop += (Math.min(...nodes) > at.node ? -1 : 1) * view.clientHeight * 1.5;
    if (view.scrollTop === was && tries > 6) break;
  }
  if (!found) return false;
  const page = found.closest("[data-docx-page-body]") ?? found;
  const range = wordsIn(found, at.words) ?? wordsIn(page, at.words) ?? rowOf(found, at.words) ?? wordsIn(found, found.textContent ?? "");
  paintWords(range);
  const center = () => {
    const box = (range ?? found!).getBoundingClientRect();
    const seen = view.getBoundingClientRect();
    view.scrollTop += box.top + box.height / 2 - seen.top - seen.height / 2;
  };
  center();
  await frame();
  if (!stopped()) center(); // pages drawn above on the way can have moved it
  return true;
}
