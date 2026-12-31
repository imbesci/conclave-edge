const CITE_ABBREVS = new Set([
  "u.s",
  "u.k",
  "e.u",
  "u.s.a",
  "inc",
  "corp",
  "ltd",
  "llc",
  "co",
  "vs",
  "v",
  "e.g",
  "i.e",
  "etc",
  "mr",
  "mrs",
  "ms",
  "dr",
  "prof",
  "sr",
  "jr",
  "no",
  "nos",
  "fig",
  "figs",
  "est",
  "approx",
  "jan",
  "feb",
  "mar",
  "apr",
  "jun",
  "jul",
  "aug",
  "sep",
  "sept",
  "oct",
  "nov",
  "dec",
  "st",
  "ave",
  "dept",
  "rev",
  "fy",
  "q1",
  "q2",
  "q3",
  "q4",
  "pp",
  "p",
  "al",
  "vol",
  "sec",
  "ch",
]);
function isAbbrevBeforeDot(text: string, dotIdx: number): boolean {
  let start = dotIdx;
  while (start > 0 && /[A-Za-z0-9.]/.test(text[start - 1]!)) start--;
  const token = text.slice(start, dotIdx).toLowerCase();
  if (!token) return false;
  if (CITE_ABBREVS.has(token)) return true;
  if (/^[a-z]$/.test(token)) return true;
  if (/^[a-z](?:\.[a-z])+$/.test(token)) return true;
  return false;
}
function findSentenceBreakPositions(text: string): number[] {
  const breaks: number[] = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const ch = text[i]!;
    if (ch === "." || ch === "!" || ch === "?") {
      const punctStart = i;
      while (i < n && (text[i] === "." || text[i] === "!" || text[i] === "?")) i++;
      const punctLen = i - punctStart;
      while (
        i < n &&
        (text[i] === '"' ||
          text[i] === "'" ||
          text[i] === ")" ||
          text[i] === "]" ||
          text[i] === "”" ||
          text[i] === "’")
      )
        i++;
      if (i < n && !/\s/.test(text[i]!)) continue;
      let nextIdx = i;
      while (nextIdx < n && /\s/.test(text[nextIdx]!)) nextIdx++;
      if (ch === "." && punctLen === 1) {
        if (isAbbrevBeforeDot(text, punctStart)) continue;
        if (nextIdx < n && /[a-z]/.test(text[nextIdx]!)) continue;
      }
      breaks.push(nextIdx);
      continue;
    }
    i++;
  }
  return breaks;
}

type Tok = { kind: "text"; value: string } | { kind: "ref"; el: HTMLElement };

function findCitedText(
  block: Element,
  tokens: Tok[],
  btnIdx: number,
  beforeParts: string[],
): string | undefined {
  let before = beforeParts.join("").replace(/\s+/g, " ").trim();
  before = before.replace(/^[.,;:)\]]+\s*/, "");
  if (before) {
    const probe = before.replace(/[.!?]+["')\]]*$/, "");
    const breaks = findSentenceBreakPositions(probe).filter((pos) => pos > 0 && pos < probe.length);
    if (breaks.length > 0) {
      before = before.slice(breaks[breaks.length - 1]!).trim();
    }
    if (before.length > 260) {
      const tail = before.slice(-260);
      const ws = tail.indexOf(" ");
      before = (ws > 0 && ws < 40 ? tail.slice(ws + 1) : tail).trim();
    }
  }

  const afterParts: string[] = [];
  let hasSubstantiveAfter = false;
  for (let i = btnIdx + 1; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.kind === "ref") {
      if (hasSubstantiveAfter) break;
      continue;
    }
    afterParts.push(tok.value);
    if (/[A-Za-z0-9]{2,}/.test(tok.value)) hasSubstantiveAfter = true;
  }
  const afterRaw = afterParts.join("").replace(/\s+/g, " ").trim();
  const beforeEndsSentence = /[.!?]["')\]]*$/.test(before);
  const afterStartsTerminal = /^[.!?]/.test(afterRaw);

  let ctx = before;
  if (afterRaw && ((!beforeEndsSentence && !afterStartsTerminal) || ctx.length < 24)) {
    const cleanedAfter = afterStartsTerminal ? afterRaw.replace(/^[.!?]+\s*/, "") : afterRaw;
    if (cleanedAfter && (!afterStartsTerminal || ctx.length < 16)) {
      const breaks = findSentenceBreakPositions(cleanedAfter);
      const firstSentence = (breaks.length > 0 ? cleanedAfter.slice(0, breaks[0]!) : cleanedAfter).trim();
      if (firstSentence) {
        const joiner = /^[.,;:!?)\]]/.test(firstSentence) ? "" : " ";
        ctx = `${ctx}${ctx ? joiner : ""}${firstSentence}`.trim();
      }
    }
  }

  if (block.tagName === "TD") {
    const row = block.closest("tr");
    const table = block.closest("table");
    const headers: string[] = [];
    if (row) {
      const cells = Array.from(row.cells);
      const colIdx = cells.indexOf(block as HTMLTableCellElement);
      const firstCell = cells[0];
      if (!/[A-Za-z0-9]{2,}/.test(ctx)) {
        ctx = cells
          .filter((c) => c !== block)
          .map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())
          .filter(Boolean)
          .join(" · ");
      } else if (firstCell && firstCell !== block) {
        const rowHdr = (firstCell.textContent ?? "").replace(/\s+/g, " ").trim();
        if (rowHdr) headers.push(rowHdr);
      }
      if (table && colIdx >= 0) {
        const headerRow =
          table.querySelector<HTMLTableRowElement>("thead tr") ??
          table.querySelector<HTMLTableRowElement>("tr");
        const colCell = headerRow && headerRow !== row ? headerRow.cells[colIdx] : undefined;
        const colHdr = (colCell?.textContent ?? "").replace(/\s+/g, " ").trim();
        if (colHdr && !headers.includes(colHdr)) headers.push(colHdr);
      }
    }
    if (headers.length > 0) {
      ctx = `${headers.join(" · ")}: ${ctx}`.trim();
    }
  }

  if (ctx.length > 320) ctx = ctx.slice(0, 320).trim();
  return ctx || undefined;
}

export function extractCiteContextFromButton(btn: HTMLElement): string | undefined {
  const block = btn.closest("p, li, td, th, h1, h2, h3, h4, blockquote");
  if (!block) return undefined;

  const tokens: Tok[] = [];
  const walkDom = (node: globalThis.Node) => {
    if (node.nodeType === 3) {
      const value = node.textContent ?? "";
      if (value) tokens.push({ kind: "text", value });
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    if (el.classList.contains("md-ref")) {
      tokens.push({ kind: "ref", el });
      return;
    }
    if (el.tagName === "UL" || el.tagName === "OL") return;
    for (const child of el.childNodes) walkDom(child);
  };
  walkDom(block);

  const btnIdx = tokens.findIndex((t) => t.kind === "ref" && t.el === btn);
  if (btnIdx < 0) return undefined;

  const beforeParts: string[] = [];
  let hasSubstantiveBefore = false;
  for (let i = btnIdx - 1; i >= 0; i--) {
    const tok = tokens[i]!;
    if (tok.kind === "ref") {
      if (hasSubstantiveBefore) break;
      continue;
    }
    beforeParts.unshift(tok.value);
    if (/[A-Za-z0-9]{2,}/.test(tok.value)) hasSubstantiveBefore = true;
  }

  return findCitedText(block, tokens, btnIdx, beforeParts);
}
