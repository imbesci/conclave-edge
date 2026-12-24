/** Marks unsupported claims in a rendered answer at the exact place the check found them in its source text. */
import type { ExtraProps } from "react-markdown";

import type { FlaggedClaim } from "./verification";

type Element = NonNullable<ExtraProps["node"]>;
type ElementContent = Element["children"][number];
type Text = Extract<ElementContent, { type: "text" }>;
type Root = { type: "root"; children: any[] };

export type ClaimRange = { from: number; to: number; n: number };

/** The claims' places in ``text``. Core counts characters (code points), JavaScript counts UTF-16 units. */
export function claimRanges(text: string, flagged: FlaggedClaim[]): ClaimRange[] {
  const units: number[] = [];
  if (/[\u{10000}-\u{10FFFF}]/u.test(text)) {
    let at = 0;
    for (const char of text) {
      units.push(at);
      at += char.length;
    }
    units.push(at);
  }
  const unit = (i: number) => (units.length ? (units[i] ?? text.length) : i);
  const out: ClaimRange[] = [];
  for (const c of [...flagged].sort((a, b) => a.start - b.start)) {
    const range = { from: unit(c.start), to: Math.min(unit(c.end), text.length), n: c.n };
    if (range.to > range.from && range.from >= (out[out.length - 1]?.to ?? 0)) out.push(range);
  }
  return out;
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

function split(node: Text, source: string, ranges: ClaimRange[]): ElementContent[] {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start == null || end == null) return [node];
  const near = ranges.filter((r) => r.from < end && r.to > start);
  if (!near.length) return [node];
  const at = places(source.slice(start, end), node.value, start);
  const owner = at.map((p) => near.find((r) => p >= r.from && p < r.to)?.n);
  const out: ElementContent[] = [];
  for (let i = 0; i < node.value.length; ) {
    let j = i;
    while (j < node.value.length && owner[j] === owner[i]) j++;
    const text: Text = { type: "text", value: node.value.slice(i, j) };
    const n = owner[i];
    out.push(n === undefined || !text.value.trim() ? text : { type: "element", tagName: "mark", properties: { dataClaim: n }, children: [text] });
    i = j;
  }
  return out;
}

export function rehypeClaimMarks({ source, ranges }: { source: string; ranges: ClaimRange[] }) {
  const walk = (parent: Root | Element) => {
    parent.children = (parent.children as ElementContent[]).flatMap((child) => {
      if (child.type === "text") return split(child, source, ranges);
      if (child.type === "element" && child.tagName !== "code") walk(child);
      return [child];
    });
  };
  return (tree: Root) => {
    if (ranges.length) walk(tree);
  };
}

export function hastText(node: Root | Element | ElementContent | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value;
  return "children" in node ? (node.children as ElementContent[]).map(hastText).join("") : "";
}
