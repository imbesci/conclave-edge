import type {
  ParsedFlowNode,
  ParsedFlowEdge,
  NodeStyle,
  FlowNode,
  ParsedMermaid,
} from "./mermaid-diagram-types";
import { parseFlowChain } from "./parse-flow-chain";
import { MAX_LINE_CHARS } from "./mermaid-diagram-constants";

export const MAX_MERMAID_NODES = 200;
export const MAX_MERMAID_EDGES = 400;
const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
export function parseClassDefProps(spec: string): NodeStyle {
  const out: NodeStyle = {};
  for (const part of spec.split(",")) {
    const idx = part.indexOf(":");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!SAFE_HEX_COLOR_RE.test(val)) continue;
    if (key === "fill") out.fill = val;
    else if (key === "stroke") out.stroke = val;
    else if (key === "color") out.color = val;
  }
  return out;
}
export function parseNodeToken(
  raw: string,
): { id: string; label: string; shape: FlowNode["shape"]; className?: string } | null {
  const trimmed = raw.trim().replace(/;+$/, "");
  let className: string | undefined;
  const clsMatch = /:::([A-Za-z0-9_-]+)$/.exec(trimmed);
  const s = (clsMatch ? trimmed.slice(0, clsMatch.index) : trimmed).trim();
  if (clsMatch) className = clsMatch[1];
  if (!s) return null;
  let idEnd = 0;
  while (idEnd < s.length && /[A-Za-z0-9_-]/.test(s[idEnd]!)) idEnd++;
  if (idEnd === 0) return null;
  const id = s.slice(0, idEnd);
  const rest = s.slice(idEnd).trim();
  const extra = className ? { className } : {};
  if (!rest) return { id, label: id, shape: "rect", ...extra };

  const stripQuotes = (v: string) => v.trim().replace(/^["'`]|["'`]$/g, "");
  if (rest.startsWith("[(") && rest.endsWith(")]"))
    return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "db", ...extra };
  if (rest.startsWith("([") && rest.endsWith("])"))
    return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "round", ...extra };
  if (rest.startsWith("((") && rest.endsWith("))"))
    return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "round", ...extra };
  if (rest.startsWith("[[") && rest.endsWith("]]"))
    return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "rect", ...extra };
  if (rest.startsWith("{{") && rest.endsWith("}}"))
    return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "diamond", ...extra };
  if (rest.startsWith("{") && rest.endsWith("}"))
    return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "diamond", ...extra };
  if (rest.startsWith("(") && rest.endsWith(")"))
    return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "round", ...extra };
  if (rest.startsWith("[") && rest.endsWith("]"))
    return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "rect", ...extra };
  return null;
}
export function splitAmpOperands(segment: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let sq = 0;
  let pa = 0;
  let cu = 0;
  let inQuote = false;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i]!;
    if (inQuote) {
      if (ch === '"' && segment[i - 1] !== "\\") inQuote = false;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      continue;
    }
    if (ch === "[") sq++;
    else if (ch === "]") sq = Math.max(0, sq - 1);
    else if (ch === "(") pa++;
    else if (ch === ")") pa = Math.max(0, pa - 1);
    else if (ch === "{") cu++;
    else if (ch === "}") cu = Math.max(0, cu - 1);
    else if (ch === "&" && sq === 0 && pa === 0 && cu === 0) {
      const piece = segment.slice(start, i).trim();
      if (piece) parts.push(piece);
      start = i + 1;
    }
  }
  const tail = segment.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}
type CollectNodesAndEdgesOptions = {
  source: string;
  lines: string[];
  nodeMap: Map<string, ParsedFlowNode>;
  classDefs: Map<string, NodeStyle>;
  nodeClassAssignments: Map<string, string>;
  directNodeStyles: Map<string, NodeStyle>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
};
type ReadFlowLinesOptions = {
  lines: string[];
  classDefs: Map<string, NodeStyle>;
  nodeClassAssignments: Map<string, string>;
  directNodeStyles: Map<string, NodeStyle>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
  groupStack: string[];
  rawEdges: ParsedFlowEdge[];
  upsert: (tok: { id: string; label: string; shape: FlowNode["shape"]; className?: string }) => void;
};

function readFlowLines({
  lines,
  classDefs,
  nodeClassAssignments,
  directNodeStyles,
  groupTitles,
  groupOrder,
  groupStack,
  rawEdges,
  upsert,
}: ReadFlowLinesOptions) {
  let autoSubgraphIdx = 0;
  for (const ln of lines.slice(1)) {
    if (ln.length > MAX_LINE_CHARS) continue;
    if (/^subgraph\b/i.test(ln)) {
      const rest = ln.replace(/^subgraph\s+/i, "").trim();
      if (rest) {
        let gid: string;
        let title: string;
        const bracketMatch = /^([A-Za-z0-9_-]+)\s*\[\s*["']?([^\]"']+)["']?\s*\]$/.exec(rest);
        const quotedOnlyMatch = /^"([^"]+)"$/.exec(rest);
        const singleIdMatch = /^([A-Za-z0-9_-]+)$/.exec(rest);
        if (bracketMatch) {
          gid = bracketMatch[1]!;
          title = bracketMatch[2]!.trim();
        } else if (quotedOnlyMatch) {
          gid = `__sg_${autoSubgraphIdx++}`;
          title = quotedOnlyMatch[1]!.trim();
        } else if (singleIdMatch) {
          gid = singleIdMatch[1]!;
          title = gid;
        } else {
          gid = `__sg_${autoSubgraphIdx++}`;
          title = rest.replace(/^["']|["']$/g, "").trim();
        }
        if (!groupTitles.has(gid)) groupOrder.push(gid);
        groupTitles.set(gid, title || gid);
        groupStack.push(gid);
      }
      continue;
    }
    if (/^end\s*;?$/.test(ln)) {
      groupStack.pop();
      continue;
    }
    const classDefMatch = /^classDef\s+([A-Za-z0-9_-]+)\s+(.+)$/i.exec(ln);
    if (classDefMatch) {
      classDefs.set(classDefMatch[1]!, parseClassDefProps(classDefMatch[2]!));
      continue;
    }
    const classAssignMatch = /^class\s+([A-Za-z0-9_,\s-]+?)\s+([A-Za-z0-9_-]+)\s*;?$/i.exec(ln);
    if (classAssignMatch) {
      const clsName = classAssignMatch[2]!;
      for (const id of classAssignMatch[1]!
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)) {
        nodeClassAssignments.set(id, clsName);
      }
      continue;
    }
    const styleMatch = /^style\s+([A-Za-z0-9_-]+)\s+(.+)$/i.exec(ln);
    if (styleMatch) {
      directNodeStyles.set(styleMatch[1]!, parseClassDefProps(styleMatch[2]!));
      continue;
    }
    if (/^(?:direction|linkStyle|click)\b/i.test(ln)) continue;

    const chain = parseFlowChain(ln);
    if (chain) {
      const operandGroups = chain.nodes.map((seg) => splitAmpOperands(seg).map(parseNodeToken));
      if (operandGroups.some((grp) => grp.length === 0 || grp.some((n) => !n))) {
        continue;
      }
      for (const grp of operandGroups) {
        for (const pn of grp) upsert(pn!);
      }
      for (let k = 0; k < chain.edges.length; k++) {
        for (const src of operandGroups[k]!) {
          for (const dst of operandGroups[k + 1]!) {
            rawEdges.push({
              from: src!.id,
              to: dst!.id,
              label: chain.edges[k]!.label,
              dashed: chain.edges[k]!.dashed,
              undirected: chain.edges[k]!.undirected,
            });
          }
        }
      }
    } else {
      const single = parseNodeToken(ln);
      if (single) upsert(single);
    }
  }
}

export function collectNodesAndEdges({
  source,
  lines,
  nodeMap,
  classDefs,
  nodeClassAssignments,
  directNodeStyles,
  groupTitles,
  groupOrder,
}: CollectNodesAndEdgesOptions) {
  const groupStack: string[] = [];
  const rawEdges: ParsedFlowEdge[] = [];

  const upsert = (tok: { id: string; label: string; shape: FlowNode["shape"]; className?: string }) => {
    const activeGroup = groupStack.at(-1);
    const existing = nodeMap.get(tok.id);
    if (tok.className) nodeClassAssignments.set(tok.id, tok.className);
    if (!existing) {
      nodeMap.set(tok.id, {
        id: tok.id,
        label: tok.label,
        shape: tok.shape,
        ...(activeGroup ? { groupId: activeGroup } : {}),
      });
    } else {
      const nextLabel = existing.label === existing.id && tok.label !== tok.id ? tok.label : existing.label;
      const nextShape = existing.label === existing.id && tok.label !== tok.id ? tok.shape : existing.shape;
      nodeMap.set(tok.id, {
        ...existing,
        label: nextLabel,
        shape: nextShape,
        ...(activeGroup && !existing.groupId ? { groupId: activeGroup } : {}),
      });
    }
  };

  readFlowLines({
    lines,
    classDefs,
    nodeClassAssignments,
    directNodeStyles,
    groupTitles,
    groupOrder,
    groupStack,
    rawEdges,
    upsert,
  });

  if (!nodeMap.size) return { outcome: { kind: "raw", source } satisfies ParsedMermaid };
  if (nodeMap.size > MAX_MERMAID_NODES || rawEdges.length > MAX_MERMAID_EDGES) {
    return {
      outcome: { kind: "raw", source, reason: "Diagram exceeds render size limit." } satisfies ParsedMermaid,
    };
  }

  const candidateMembersByGroup = new Map<string, string[]>();
  for (const n of nodeMap.values()) {
    if (n.groupId) {
      const arr = candidateMembersByGroup.get(n.groupId) ?? [];
      arr.push(n.id);
      candidateMembersByGroup.set(n.groupId, arr);
    }
  }
  const removedGroupPlaceholders = new Set<string>();
  for (const gid of groupTitles.keys()) {
    if (candidateMembersByGroup.has(gid) && nodeMap.get(gid)?.label === gid) {
      nodeMap.delete(gid);
      removedGroupPlaceholders.add(gid);
    }
  }
  if (!nodeMap.size) return { outcome: { kind: "raw", source } satisfies ParsedMermaid };

  const membersByGroup = new Map<string, string[]>();
  for (const [gid, ids] of candidateMembersByGroup.entries()) {
    const clean = ids.filter((id) => nodeMap.has(id) && !removedGroupPlaceholders.has(id));
    if (clean.length > 0) membersByGroup.set(gid, clean);
  }
  return { rawEdges, membersByGroup };
}
