/** Marks in rendered markdown: unsupported claims, at the place the check found them in the source text, and passages that
 * somebody quoted. They are part of what React renders, so they never get lost when the page is drawn again. */
import type { ExtraProps } from "react-markdown";

import { findQuote } from "./quote";
import type { ClaimSpan, FlaggedClaim } from "./verification";

type Element = NonNullable<ExtraProps["node"]>;
type ElementContent = Element["children"][number];
type Text = Extract<ElementContent, { type: "text" }>;
type Root = { type: "root"; children: any[] };

export type ClaimRange = { from: number; to: number; n: number; passing?: boolean };

/** The claims' places in ``text``. Both core (_utf16) and JavaScript index by UTF-16 code units. */
export function claimRanges(text: string, items: Array<FlaggedClaim | ClaimSpan>): ClaimRange[] {
  const normalized: ClaimRange[] = [];
  for (const c of items) {
    if ("waiting" in c && c.waiting) continue;
    const passing =
      "passes" in c
        ? Boolean(c.passes)
        : c.verdict === "supported" || c.verdict === "calculated";
    const from = Math.max(0, Math.min(c.start, text.length));
    const to = Math.max(0, Math.min(c.end, text.length));
    if (to > from) normalized.push({ from, to, n: c.n, passing });
  }
  // Place flagged (non-passing) ranges before passing ones so a passing span can never drop an overlapping flagged mark.
  const ordered = [
    ...normalized.filter((r) => !r.passing).sort((a, b) => a.from - b.from || a.n - b.n),
    ...normalized.filter((r) => r.passing).sort((a, b) => a.from - b.from || a.n - b.n),
  ];
  const kept: ClaimRange[] = [];
  for (const r of ordered) {
    if (!kept.some((k) => r.from < k.to && k.from < r.to)) kept.push(r);
  }
  kept.sort((a, b) => a.from - b.from);
  return kept;
}

/** For each character of the shown text, its place in the source: they differ at escapes ("\\*"), entities and trimmed spaces. */
function places(source: string, shown: string, start: number): number[] {
  if (source === shown) return Array.from({ length: shown.length }, (_, i) => start + i);
  const out: number[] = [];
  let i = 0;
  for (const char of shown.split("")) {
    while (i < source.length && source[i] !== char && (source[i] === "\\" || /\s/.test(source[i]!))) i++;
    out.push(start + i);
    const entity = source[i] === "&" ? /^&#?\w+;/.exec(source.slice(i, i + 40)) : null;
    i += entity ? entity[0].length : 1;
  }
  return out;
}

const HAS_WORD_CHAR = /[\p{L}\p{N}]/u;

function split(node: Text, source: string, ranges: ClaimRange[], seenFirst: Set<number>): ElementContent[] {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start == null || end == null) return [node];
  const near = ranges.filter((r) => r.from < end && r.to > start);
  if (!near.length) return [node];
  const at = places(source.slice(start, end), node.value, start);
  const owner = at.map((p) => near.find((r) => p >= r.from && p < r.to));
  const out: ElementContent[] = [];
  for (let i = 0; i < node.value.length; ) {
    let j = i;
    while (j < node.value.length && owner[j]?.n === owner[i]?.n) j++;
    const text: Text = { type: "text", value: node.value.slice(i, j) };
    const hit = owner[i];
    if (!hit || !HAS_WORD_CHAR.test(text.value)) {
      out.push(text);
    } else {
      const isFirst = !seenFirst.has(hit.n);
      if (isFirst) seenFirst.add(hit.n);
      if (hit.passing) {
        out.push({
          type: "element",
          tagName: "span",
          properties: { dataClaimPass: hit.n, ...(isFirst ? { dataClaimFirst: "1" } : {}) },
          children: [text],
        });
      } else {
        out.push({
          type: "element",
          tagName: "mark",
          properties: { dataClaim: hit.n, ...(isFirst ? { dataClaimFirst: "1" } : {}) },
          children: [text],
        });
      }
    }
    i = j;
  }
  return out;
}

const SKIP_CLAIM_TAGS = new Set(["code", "a", "button", "cite-ref"]);

export function rehypeClaimMarks({ source, ranges }: { source: string; ranges: ClaimRange[] }) {
  return (tree: Root) => {
    if (!ranges.length) return;
    const seenFirst = new Set<number>();
    const walk = (parent: Root | Element) => {
      parent.children = (parent.children as ElementContent[]).flatMap((child) => {
        if (child.type === "text") return split(child, source, ranges, seenFirst);
        if (child.type === "element" && !SKIP_CLAIM_TAGS.has(child.tagName)) walk(child);
        return [child];
      });
    };
    walk(tree);
  };
}

export type QuoteMark = { id: string; quote: string; title?: string; active?: boolean; cited?: boolean };

const INLINE = new Set(["a", "b", "code", "del", "em", "i", "mark", "s", "span", "strong", "sub", "sup"]);

/** Marks each quote once, also where it runs through bold words, links or several paragraphs. */
export function rehypeQuoteMarks({ marks }: { marks: QuoteMark[] }) {
  return (tree: Root) => {
    if (!marks.length) return;
    const nodes: { node: Text; at: number }[] = [];
    let shown = "";
    const read = (parent: Root | Element) => {
      for (const child of parent.children as ElementContent[]) {
        if (child.type === "text") {
          nodes.push({ node: child, at: shown.length });
          shown += child.value;
        } else if (child.type === "element") {
          if (child.tagName === "pre") continue; // code blocks draw their own text
          const block = !INLINE.has(child.tagName);
          if (block || child.tagName === "br") shown += "\n";
          if (child.tagName === "code") shown += hastText(child);
          else read(child);
          if (block) shown += "\n";
        }
      }
    };
    read(tree);
    const spans: { from: number; to: number; mark: QuoteMark }[] = [];
    for (const mark of marks) {
      const hit = findQuote(shown, mark.quote);
      if (hit && !spans.some((s) => hit[0] < s.to && s.from < hit[1])) spans.push({ from: hit[0], to: hit[1], mark });
    }
    if (!spans.length) return;
    spans.sort((a, b) => a.from - b.from);
    const cut = new Map<Text, ElementContent[]>();
    for (const { node, at } of nodes) {
      const near = spans.filter((s) => s.from < at + node.value.length && s.to > at);
      if (!near.length) continue;
      const parts: ElementContent[] = [];
      let pos = 0;
      const plain = (to: number) => {
        if (to > pos) parts.push({ type: "text", value: node.value.slice(pos, to) });
      };
      for (const { from, to, mark } of near) {
        const [a, b] = [Math.max(0, from - at), Math.min(node.value.length, to - at)];
        if (!node.value.slice(a, b).trim()) continue;
        plain(a);
        parts.push({
          type: "element",
          tagName: "mark",
          properties: {
            className: mark.active || mark.cited ? ["review-mark", "is-active"] : ["review-mark"],
            title: mark.title,
            ...(mark.cited ? { dataCiteHit: "true" } : { dataReviewCmt: mark.id }),
          },
          children: [{ type: "text", value: node.value.slice(a, b) }],
        });
        pos = b;
      }
      plain(node.value.length);
      cut.set(node, parts);
    }
    const put = (parent: Root | Element) => {
      parent.children = (parent.children as ElementContent[]).flatMap((child) => {
        if (child.type === "text") return cut.get(child) ?? [child];
        if (child.type === "element") put(child);
        return [child];
      });
    };
    put(tree);
  };
}

export function hastText(node: Root | Element | ElementContent | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value;
  return "children" in node ? (node.children as ElementContent[]).map(hastText).join("") : "";
}
