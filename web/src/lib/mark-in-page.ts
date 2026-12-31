import { findQuote } from "./quote";

const NAME = "cited-words";

type Painter = { highlights?: Map<string, unknown> & { delete: (k: string) => boolean } };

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

export function paintWords(range: Range | null): void {
  const all = (globalThis.CSS as unknown as Painter | undefined)?.highlights;
  const Highlight = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!all || !Highlight) return;
  if (range) all.set(NAME, new Highlight(range));
  else all.delete(NAME);
}

function rowOf(el: Element, words: string): Range | null {
  const row = el.closest("tr");
  const cells = [...(row?.cells ?? [])].map((c) => (c.textContent ?? "").trim()).filter(Boolean);
  if (!row || cells.filter((c) => findQuote(words, c)).length < 2) return null;
  const range = document.createRange();
  range.selectNodeContents(row);
  return range;
}

const frame = () => new Promise((done) => setTimeout(done, 60));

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
    const inRow = (p: HTMLElement) => {
      const text = p.closest("tr")?.textContent ?? "";
      return !at.row?.length || at.row.every((c) => findQuote(text, c.slice(0, 160)) || c.trim().length < 2);
    };
    return start < 0
      ? undefined
      : shown.slice(start).find((p) => findQuote(p.textContent ?? "", at.block.slice(0, 160)) && inRow(p));
  };
  let found = find();
  if (!found) view.scrollTop = at.share * view.scrollHeight - view.clientHeight / 2;
  for (let tries = 0; !found && tries < 60; tries++) {
    await frame();
    if (stopped()) return false;
    found = find();
    if (found) break;
    const nodes = paragraphs().map(nodeOf).filter(Number.isFinite);
    if (!nodes.length || tries % 2) continue;
    const was = view.scrollTop;
    view.scrollTop += (Math.min(...nodes) > at.node ? -1 : 1) * view.clientHeight * 1.5;
    if (view.scrollTop === was && tries > 6) break;
  }
  if (!found) return false;
  const page = found.closest("[data-docx-page-body]") ?? found;
  const range =
    wordsIn(found, at.words) ??
    wordsIn(page, at.words) ??
    rowOf(found, at.words) ??
    wordsIn(found, found.textContent ?? "");
  paintWords(range);
  const center = () => {
    const box = (range ?? found!).getBoundingClientRect();
    const seen = view.getBoundingClientRect();
    view.scrollTop += box.top + box.height / 2 - seen.top - seen.height / 2;
  };
  center();
  await frame();
  if (!stopped()) center();
  return true;
}
