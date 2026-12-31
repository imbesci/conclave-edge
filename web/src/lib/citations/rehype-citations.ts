import { BRACKETED } from "@/lib/citations/bracketed";
import { idsIn, idReader } from "@/lib/citations/citation-index";

type Node = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
};
const STEP_ID = /^(?:calc_|cell-|chk_)[\w-]{6,}$/;
const MADE_ID = /^(?:[a-z]{1,4}_[0-9a-f]{8,}(?:#[\d,;#\s–-]+)?|[\w:.-]*#\d[\d,;#\s–-]*)$/;
const LIKE_ID = /^[a-z][a-z0-9_]*[-_:#][\w:#.,-]*$/;
type CiteOptions = {
  isSource?: (id: string) => boolean;
  isPassage?: (id: string) => boolean;
  hideUnknown?: boolean;
};
function markBracketed(node: Node, read: (written: string) => string[] | null): Node[] {
  if (node.type !== "text" || !node.value) return [node];
  const out: Node[] = [];
  let from = 0;
  for (const m of node.value.matchAll(BRACKETED)) {
    const ids = idsIn(m[1]!, read);
    if (!ids) continue;
    const before = node.value.slice(from, m.index).replace(/\s+$/, "");
    if (before) out.push({ type: "text", value: before });
    out.push({ type: "element", tagName: "cite-ref", properties: { dataRefs: ids }, children: [] });
    from = m.index + m[0].length;
  }
  if (!out.length) return [node];
  if (from < node.value.length) out.push({ type: "text", value: node.value.slice(from) });
  return out;
}
const SEPARATOR = /^\s*(?:[,;&]|and)?\s*$/;
const isCite = (k?: Node) => k?.tagName === "cite-ref";
const codeText = (k?: Node) => {
  const only = k?.tagName === "code" && k.children?.length === 1 ? k.children[0] : undefined;
  return only?.type === "text" ? only.value!.trim() : "";
};
function aloneInBrackets(kids: Node[], i: number, isId: RegExp): boolean {
  const edge = (step: 1 | -1, bracket: RegExp) => {
    for (let j = i + step; kids[j]; j += step) {
      const kid = kids[j]!;
      if (kid.type === "text") {
        if (bracket.test(kid.value!)) return true;
        if (!SEPARATOR.test(kid.value!)) return false;
      } else if (!isCite(kid) && !isId.test(codeText(kid))) return false;
    }
    return false;
  };
  return edge(-1, /\(\s*$/) && edge(1, /^\s*\)/);
}

export function rehypeCitations({
  isSource = () => false,
  isPassage = isSource,
  hideUnknown = false,
}: CiteOptions) {
  return (tree: Node) => {
    const read = idReader(isSource, isPassage);
    const walk = (node: Node) => {
      if (!node.children || node.tagName === "pre") return;
      const kids: Node[] = [];
      for (const kid of node.children) {
        const written = codeText(kid);
        const ids = written ? read(written) : null;
        if (ids)
          kids.push({ type: "element", tagName: "cite-ref", properties: { dataRefs: ids }, children: [] });
        else if (kid.type === "text" && node.tagName !== "code") kids.push(...markBracketed(kid, read));
        else {
          walk(kid);
          kids.push(kid);
        }
      }
      for (const [i, kid] of kids.entries()) {
        const id = codeText(kid);
        const beside = kids.some((k, j) => isCite(k) && Math.abs(j - i) <= 2);
        const isId = hideUnknown || beside ? LIKE_ID : MADE_ID;
        if (id && (STEP_ID.test(id) || (isId.test(id) && aloneInBrackets(kids, i, isId))))
          kids[i] = { type: "element", tagName: "cite-ref", properties: { dataRefs: [] }, children: [] };
      }
      node.children = kids;
      for (let i = 0; i < kids.length; i++) {
        if (!isCite(kids[i])) continue;
        let end = i;
        for (;;) {
          if (isCite(kids[end + 1])) end += 1;
          else if (
            isCite(kids[end + 2]) &&
            kids[end + 1]?.type === "text" &&
            SEPARATOR.test(kids[end + 1]!.value ?? "")
          )
            end += 2;
          else break;
        }
        const refs = kids
          .slice(i, end + 1)
          .filter(isCite)
          .flatMap((k) => k.properties!.dataRefs as string[]);
        kids[i]!.properties = { dataRefs: refs };
        kids.splice(i + 1, end - i);
        const before = kids[i - 1];
        const after = kids[i + 1];
        if (
          before?.type === "text" &&
          after?.type === "text" &&
          /\(\s*$/.test(before.value!) &&
          /^\s*\)/.test(after.value!)
        ) {
          before.value = before.value!.replace(/\s*\(\s*$/, "");
          after.value = after.value!.replace(/^\s*\)/, "");
        }
        if (before?.type === "text") before.value = before.value!.replace(/\s+$/, "");
        const tail = after?.type === "text" ? /^[.,;:!?]+/.exec(after.value!)?.[0] : undefined;
        if (tail && refs.length) {
          after!.value = after!.value!.slice(tail.length);
          kids[i]!.properties!.dataTail = tail;
        }
      }
    };
    walk(tree);
  };
}
