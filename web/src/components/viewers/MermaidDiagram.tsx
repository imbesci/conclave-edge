import { Code2, GitFork } from "lucide-react";
import { forwardRef, type RefObject, useImperativeHandle, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { triggerBlobDownload } from "@/lib/diagrams";

type NodeStyle = {
  fill?: string;
  stroke?: string;
  color?: string;
};

type FlowNode = {
  id: string;
  label: string;
  lines: string[];
  shape: "rect" | "round" | "diamond" | "db";
  groupId?: string;
  style?: NodeStyle;
  rank: number;
  lane: number;
  x: number;
  y: number;
  w: number;
  h: number;
};

type FlowGroup = {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

type FlowEdge = {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
  undirected: boolean;
  path: string;
  lx: number;
  ly: number;
};

type SeqActor = { id: string; label: string; x: number };
type SeqMsg = { fromX: number; toX: number; y: number; label: string; dashed: boolean };

type ParsedMermaid =
  | {
      kind: "flow";
      dir: "LR" | "TD";
      width: number;
      height: number;
      groups: FlowGroup[];
      nodes: FlowNode[];
      edges: FlowEdge[];
    }
  | { kind: "sequence"; width: number; height: number; actors: SeqActor[]; messages: SeqMsg[] }
  | { kind: "raw"; source: string; reason?: string };

const MAX_MERMAID_CHARS = 50_000;
const MAX_LINE_CHARS = 2000;
const MAX_MERMAID_NODES = 200;
const MAX_MERMAID_EDGES = 400;

function stripFrontmatterAndDirectives(raw: string): string {
  let s = raw.replace(/\r\n/g, "\n").trim();
  if (s.startsWith("---\n") || s.startsWith("--- ")) {
    const endIdx = s.indexOf("\n---", 3);
    if (endIdx !== -1) {
      const afterEnd = s.indexOf("\n", endIdx + 4);
      s = afterEnd === -1 ? "" : s.slice(afterEnd + 1).trim();
    }
  }
  while (s.startsWith("%%{")) {
    const closeIdx = s.indexOf("}%%");
    if (closeIdx === -1) break;
    s = s.slice(closeIdx + 3).trim();
  }
  return s;
}

function splitLabelLines(label: string, maxCharsPerLine = 44): string[] {
  const rawLines = label
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const wrapped: string[] = [];
  for (const line of rawLines) {
    if (line.length <= maxCharsPerLine) {
      wrapped.push(line);
      continue;
    }
    let rest = line;
    while (rest.length > maxCharsPerLine) {
      let cut = rest.lastIndexOf(" ", maxCharsPerLine);
      if (cut < Math.floor(maxCharsPerLine * 0.45)) cut = maxCharsPerLine;
      wrapped.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) wrapped.push(rest);
  }
  return wrapped;
}

const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function parseClassDefProps(spec: string): NodeStyle {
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

function parseNodeToken(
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

function splitAmpOperands(segment: string): string[] {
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

function parseFlowChain(
  line: string,
): { nodes: string[]; edges: { label: string; dashed: boolean; undirected: boolean }[] } | null {
  const cleanLine = line
    .trim()
    .replace(/[ \t]{2,}/g, " ")
    .replace(/;+$/, "");
  const n = cleanLine.length;
  const nodes: string[] = [];
  const edges: { label: string; dashed: boolean; undirected: boolean }[] = [];
  let segStart = 0;
  let i = 0;
  let depthSquare = 0;
  let depthParen = 0;
  let depthCurly = 0;
  let inQuote = false;

  const isBalanced = () => depthSquare === 0 && depthParen === 0 && depthCurly === 0 && !inQuote;

  while (i < n) {
    const ch = cleanLine[i]!;
    if (inQuote) {
      if (ch === '"' && cleanLine[i - 1] !== "\\") inQuote = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inQuote = true;
      i++;
      continue;
    }
    if (ch === "[") {
      depthSquare++;
      i++;
      continue;
    }
    if (ch === "]") {
      depthSquare = Math.max(0, depthSquare - 1);
      i++;
      continue;
    }
    if (ch === "(") {
      depthParen++;
      i++;
      continue;
    }
    if (ch === ")") {
      depthParen = Math.max(0, depthParen - 1);
      i++;
      continue;
    }
    if (ch === "{") {
      depthCurly++;
      i++;
      continue;
    }
    if (ch === "}") {
      depthCurly = Math.max(0, depthCurly - 1);
      i++;
      continue;
    }

    if (isBalanced()) {
      const rest = cleanLine.slice(i);
      const mPipe = /^(-+\.+-+>|-+>|==+>|---+|<--+>|<==+>)[ \t]?\|([^|\n]{0,120})\|/.exec(rest);
      const mPlain = /^(-+\.+-+>|-+>|==+>|---+|<--+>|<==+>)/.exec(rest);
      const mInline = /^--[ \t]([^-\n]{1,120}?)[ \t]-->/.exec(rest);
      const mDashInline = /^-\.[ \t]?([^.\n]{1,120}?)[ \t]?\.->/.exec(rest);

      let matchedLen = 0;
      let label = "";
      let dashed = false;
      let undirected = false;
      if (mPipe) {
        matchedLen = mPipe[0].length;
        label = mPipe[2]!.trim().replace(/^["']|["']$/g, "");
        dashed = mPipe[1]!.includes(".");
        undirected = !mPipe[1]!.includes(">");
      } else if (mDashInline) {
        matchedLen = mDashInline[0].length;
        label = mDashInline[1]!.trim();
        dashed = true;
      } else if (mInline) {
        matchedLen = mInline[0].length;
        label = mInline[1]!.trim();
        dashed = false;
      } else if (mPlain) {
        matchedLen = mPlain[0].length;
        dashed = mPlain[1]!.includes(".");
        undirected = !mPlain[1]!.includes(">");
      }

      if (matchedLen > 0) {
        const left = cleanLine.slice(segStart, i).trim();
        if (!left) return null;
        nodes.push(left);
        edges.push({ label, dashed, undirected });
        i += matchedLen;
        segStart = i;
        continue;
      }
    }
    i++;
  }

  if (edges.length === 0) return null;
  const tail = cleanLine.slice(segStart).trim();
  if (!tail) return null;
  nodes.push(tail);
  return { nodes, edges };
}

function parseMermaid(rawCode: string): ParsedMermaid {
  const source = (rawCode || "").trim();
  if (!source) return { kind: "raw", source: "" };
  if (source.length > MAX_MERMAID_CHARS) {
    return { kind: "raw", source, reason: "Diagram exceeds 50 KB render limit." };
  }
  try {
    return parseMermaidInner(source);
  } catch {
    return { kind: "raw", source };
  }
}

type CollectNodesAndEdgesOptions = {
  source: string;
  lines: string[];
  nodeMap: Map<
    string,
    { id: string; label: string; shape: FlowNode["shape"]; groupId?: string; className?: string }
  >;
  classDefs: Map<string, NodeStyle>;
  nodeClassAssignments: Map<string, string>;
  directNodeStyles: Map<string, NodeStyle>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
};

function collectNodesAndEdges({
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
  const rawEdges: { from: string; to: string; label: string; dashed: boolean; undirected: boolean }[] = [];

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

type LayOutFlowGraphOptions = {
  dir: "LR" | "TD";
  nodeMap: Map<
    string,
    { id: string; label: string; shape: FlowNode["shape"]; groupId?: string; className?: string }
  >;
  classDefs: Map<string, NodeStyle>;
  nodeClassAssignments: Map<string, string>;
  directNodeStyles: Map<string, NodeStyle>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
  rawEdges: { from: string; to: string; label: string; dashed: boolean; undirected: boolean }[];
  membersByGroup: Map<string, string[]>;
};

type PlaceFlowNodesOptions = {
  dir: "LR" | "TD";
  nodeMap: Map<
    string,
    { id: string; label: string; shape: FlowNode["shape"]; groupId?: string; className?: string }
  >;
  classDefs: Map<string, NodeStyle>;
  nodeClassAssignments: Map<string, string>;
  directNodeStyles: Map<string, NodeStyle>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
  rawEdges: { from: string; to: string; label: string; dashed: boolean; undirected: boolean }[];
  byRank: Map<number, string[]>;
};

function buildEdges(
  dir: "LR" | "TD",
  rawEdges: { from: string; to: string; label: string; dashed: boolean; undirected: boolean }[],
  nodeById: Map<string, FlowNode>,
  groupById: Map<string, FlowGroup>,
) {
  const edges: FlowEdge[] = rawEdges
    .map((e) => {
      const a = nodeById.get(e.from) ?? groupById.get(e.from);
      const b = nodeById.get(e.to) ?? groupById.get(e.to);
      if (!a || !b || e.from === e.to) return null;
      if (dir === "LR") {
        if (Math.abs(a.x - b.x) < 16) {
          const top = a.y <= b.y ? a : b;
          const bot = a.y <= b.y ? b : a;
          const x1 = top.x + top.w / 2;
          const y1 = top.y + top.h;
          const x2 = bot.x + bot.w / 2;
          const y2 = bot.y;
          return {
            ...e,
            path: `M ${x1} ${y1} L ${x2} ${y2}`,
            lx: (x1 + x2) / 2 + 8,
            ly: (y1 + y2) / 2,
          };
        }
        const x1 = a.x + a.w;
        const y1 = a.y + a.h / 2;
        const x2 = b.x;
        const y2 = b.y + b.h / 2;
        const cx = (x1 + x2) / 2;
        return {
          ...e,
          path: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
          lx: cx,
          ly: (y1 + y2) / 2 - 6,
        };
      }
      if (Math.abs(a.y - b.y) < 16) {
        const left = a.x <= b.x ? a : b;
        const right = a.x <= b.x ? b : a;
        const x1 = left.x + left.w;
        const y1 = left.y + left.h / 2;
        const x2 = right.x;
        const y2 = right.y + right.h / 2;
        return { ...e, path: `M ${x1} ${y1} L ${x2} ${y2}`, lx: (x1 + x2) / 2, ly: (y1 + y2) / 2 - 6 };
      }
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y;
      const cy = (y1 + y2) / 2;
      return {
        ...e,
        path: `M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}`,
        lx: (x1 + x2) / 2,
        ly: cy - 4,
      };
    })
    .filter((x): x is FlowEdge => Boolean(x));
  return edges;
}

function placeFlowNodes({
  dir,
  nodeMap,
  classDefs,
  nodeClassAssignments,
  directNodeStyles,
  groupTitles,
  groupOrder,
  rawEdges,
  byRank,
}: PlaceFlowNodesOptions): ParsedMermaid {
  const dims = new Map<string, { w: number; h: number; lines: string[] }>();
  for (const [id, meta] of nodeMap.entries()) {
    const lblLines = splitLabelLines(meta.label);
    const safeLines = lblLines.length > 0 ? lblLines : [id];
    const maxChars = Math.max(...safeLines.map((l) => l.length), 6);
    const w = Math.max(176, Math.min(360, Math.round(maxChars * 6.9 + 30)));
    const h = Math.max(44, safeLines.length * 16 + 22);
    dims.set(id, { w, h, lines: safeLines });
  }

  const resolveStyle = (id: string): NodeStyle | undefined => {
    const cls = nodeClassAssignments.get(id);
    const fromClass = cls ? classDefs.get(cls) : undefined;
    const direct = directNodeStyles.get(id);
    if (!fromClass && !direct) return undefined;
    return { ...fromClass, ...direct };
  };

  const sortedRanks = [...byRank.entries()].sort((a, b) => a[0] - b[0]);
  const nodes: FlowNode[] = [];
  const nodeById = new Map<string, FlowNode>();
  let maxX = 0;
  let maxY = 0;

  if (dir === "LR") {
    let xCursor = 36;
    for (const [rank, ids] of sortedRanks) {
      const colW = Math.max(...ids.map((id) => dims.get(id)!.w), 176);
      let yCursor = 48;
      let prevGroup: string | undefined;
      ids.forEach((id, lane) => {
        const meta = nodeMap.get(id)!;
        const d = dims.get(id)!;
        if (lane > 0 && meta.groupId !== prevGroup) {
          yCursor += 38;
        }
        const style = resolveStyle(id);
        const node: FlowNode = {
          ...meta,
          ...(style ? { style } : {}),
          lines: d.lines,
          rank,
          lane,
          x: xCursor,
          y: yCursor,
          w: d.w,
          h: d.h,
        };
        nodes.push(node);
        nodeById.set(id, node);
        prevGroup = meta.groupId;
        yCursor += d.h + 22;
        maxX = Math.max(maxX, node.x + node.w);
        maxY = Math.max(maxY, node.y + node.h);
      });
      xCursor += colW + 84;
    }
  } else {
    let yCursor = 48;
    for (const [rank, ids] of sortedRanks) {
      const rowH = Math.max(...ids.map((id) => dims.get(id)!.h), 48);
      let xCursor = 36;
      let prevGroup: string | undefined;
      ids.forEach((id, lane) => {
        const meta = nodeMap.get(id)!;
        const d = dims.get(id)!;
        if (lane > 0 && meta.groupId !== prevGroup) {
          xCursor += 36;
        }
        const style = resolveStyle(id);
        const node: FlowNode = {
          ...meta,
          ...(style ? { style } : {}),
          lines: d.lines,
          rank,
          lane,
          x: xCursor,
          y: yCursor,
          w: d.w,
          h: d.h,
        };
        nodes.push(node);
        nodeById.set(id, node);
        prevGroup = meta.groupId;
        xCursor += d.w + 28;
        maxX = Math.max(maxX, node.x + node.w);
        maxY = Math.max(maxY, node.y + node.h);
      });
      yCursor += rowH + 68;
    }
  }

  const groups: FlowGroup[] = [];
  const groupById = new Map<string, FlowGroup>();
  for (const gid of groupOrder) {
    const gNodes = nodes.filter((n) => n.groupId === gid);
    if (!gNodes.length) continue;
    const gx1 = Math.min(...gNodes.map((n) => n.x)) - 14;
    const gy1 = Math.min(...gNodes.map((n) => n.y)) - 28;
    const gx2 = Math.max(...gNodes.map((n) => n.x + n.w)) + 14;
    const gy2 = Math.max(...gNodes.map((n) => n.y + n.h)) + 14;
    const grp: FlowGroup = {
      id: gid,
      title: groupTitles.get(gid) || gid,
      x: gx1,
      y: gy1,
      w: gx2 - gx1,
      h: gy2 - gy1,
    };
    groups.push(grp);
    groupById.set(gid, grp);
    maxX = Math.max(maxX, gx2);
    maxY = Math.max(maxY, gy2);
  }

  const edges = buildEdges(dir, rawEdges, nodeById, groupById);

  return {
    kind: "flow",
    dir,
    width: Math.max(360, maxX + 36),
    height: Math.max(160, maxY + 36),
    groups,
    nodes,
    edges,
  };
}

function layOutFlowGraph({
  dir,
  nodeMap,
  classDefs,
  nodeClassAssignments,
  directNodeStyles,
  groupTitles,
  groupOrder,
  rawEdges,
  membersByGroup,
}: LayOutFlowGraphOptions): ParsedMermaid {
  const rankEdges: { from: string; to: string }[] = [];
  for (const e of rawEdges) {
    const srcs = (membersByGroup.get(e.from) ?? [e.from]).filter((id) => nodeMap.has(id));
    const dsts = (membersByGroup.get(e.to) ?? [e.to]).filter((id) => nodeMap.has(id));
    if (!srcs.length || !dsts.length) continue;
    if (e.undirected && !membersByGroup.has(e.from) && !membersByGroup.has(e.to)) {
      const aGroup = nodeMap.get(e.from)?.groupId;
      const bGroup = nodeMap.get(e.to)?.groupId;
      if (aGroup && aGroup === bGroup) continue;
    }
    for (const s of srcs) {
      for (const d of dsts) {
        if (s !== d) rankEdges.push({ from: s, to: d });
      }
    }
  }

  const ranks = new Map<string, number>();
  const groupRankHint = new Map<string, number>();
  groupOrder.forEach((gid, idx) => groupRankHint.set(gid, idx));
  for (const n of nodeMap.values()) {
    ranks.set(n.id, rankEdges.length === 0 && n.groupId ? (groupRankHint.get(n.groupId) ?? 0) : 0);
  }
  const relaxRanks = () => {
    for (let pass = 0; pass < nodeMap.size; pass++) {
      let changed = false;
      for (const e of rankEdges) {
        if (!nodeMap.has(e.from) || !nodeMap.has(e.to)) continue;
        const rFrom = ranks.get(e.from) ?? 0;
        const rTo = ranks.get(e.to) ?? 0;
        if (rTo <= rFrom && e.from !== e.to) {
          ranks.set(e.to, Math.min(rFrom + 1, nodeMap.size));
          changed = true;
        }
      }
      if (!changed) break;
    }
  };
  relaxRanks();

  const hasIncoming = new Set(rankEdges.map((e) => e.to));
  let alignedAny = false;
  for (const members of membersByGroup.values()) {
    const positiveRanks = members
      .filter((id) => nodeMap.has(id) && hasIncoming.has(id) && (ranks.get(id) ?? 0) > 0)
      .map((id) => ranks.get(id) ?? 0);
    if (!positiveRanks.length) continue;
    const minGroupRank = Math.min(...positiveRanks);
    for (const id of members) {
      if (nodeMap.has(id) && !hasIncoming.has(id) && (ranks.get(id) ?? 0) < minGroupRank) {
        ranks.set(id, minGroupRank);
        alignedAny = true;
      }
    }
  }
  if (alignedAny) relaxRanks();

  const nodeDeclOrder = new Map<string, number>();
  let declIdx = 0;
  for (const id of nodeMap.keys()) nodeDeclOrder.set(id, declIdx++);

  const byRank = new Map<number, string[]>();
  for (const [id, r] of ranks) {
    if (!nodeMap.has(id)) continue;
    const arr = byRank.get(r) ?? [];
    arr.push(id);
    byRank.set(r, arr);
  }
  for (const ids of byRank.values()) {
    ids.sort((a, b) => {
      const ga = nodeMap.get(a)?.groupId;
      const gb = nodeMap.get(b)?.groupId;
      const ra = ga ? (groupRankHint.get(ga) ?? 9999) : 9999;
      const rb = gb ? (groupRankHint.get(gb) ?? 9999) : 9999;
      if (ra !== rb) return ra - rb;
      return (nodeDeclOrder.get(a) ?? 0) - (nodeDeclOrder.get(b) ?? 0);
    });
  }

  return placeFlowNodes({
    dir,
    nodeMap,
    classDefs,
    nodeClassAssignments,
    directNodeStyles,
    groupTitles,
    groupOrder,
    rawEdges,
    byRank,
  });
}

function parseMermaidInner(source: string): ParsedMermaid {
  const stripped = stripFrontmatterAndDirectives(source);
  const lines = stripped
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("%%"));

  if (!lines.length) return { kind: "raw", source };
  const head = lines[0]!;

  if (/^sequenceDiagram\b/i.test(head)) {
    const actorMap = new Map<string, string>();
    const rawMsgs: { from: string; to: string; label: string; dashed: boolean }[] = [];
    for (const ln of lines.slice(1)) {
      if (ln.length > MAX_LINE_CHARS) continue;
      const pMatch = /^(?:participant|actor)\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i.exec(ln);
      if (pMatch) {
        actorMap.set(pMatch[1]!, (pMatch[2] || pMatch[1]!).trim());
        continue;
      }
      const mMatch = /^([A-Za-z0-9_-]+)\s*(--?>>?)\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(ln);
      if (mMatch) {
        const from = mMatch[1]!;
        const to = mMatch[3]!;
        if (!actorMap.has(from)) actorMap.set(from, from);
        if (!actorMap.has(to)) actorMap.set(to, to);
        rawMsgs.push({ from, to, label: mMatch[4]!.trim(), dashed: mMatch[2]!.startsWith("--") });
      }
    }
    if (!actorMap.size) return { kind: "raw", source };
    const colW = 175;
    const actors: SeqActor[] = [...actorMap.entries()].map(([id, label], idx) => ({
      id,
      label,
      x: 90 + idx * colW,
    }));
    const xById = new Map(actors.map((a) => [a.id, a.x]));
    const messages: SeqMsg[] = rawMsgs.map((m, idx) => ({
      fromX: xById.get(m.from) ?? 90,
      toX: xById.get(m.to) ?? 90,
      y: 76 + idx * 46,
      label: m.label,
      dashed: m.dashed,
    }));
    const width = Math.max(360, actors.length * colW + 40);
    const height = Math.max(180, 110 + messages.length * 46);
    return { kind: "sequence", width, height, actors, messages };
  }

  const flowHead = /^(?:flowchart|graph)\s+(LR|RL|TD|TB|BT)\b/i.exec(head);
  if (!flowHead) return { kind: "raw", source };
  const dir: "LR" | "TD" = /^(LR|RL)$/i.test(flowHead[1]!) ? "LR" : "TD";

  const nodeMap = new Map<
    string,
    { id: string; label: string; shape: FlowNode["shape"]; groupId?: string; className?: string }
  >();
  const classDefs = new Map<string, NodeStyle>();
  const nodeClassAssignments = new Map<string, string>();
  const directNodeStyles = new Map<string, NodeStyle>();
  const groupTitles = new Map<string, string>();
  const groupOrder: string[] = [];
  const nodesAndEdges = collectNodesAndEdges({
    source,
    lines,
    nodeMap,
    classDefs,
    nodeClassAssignments,
    directNodeStyles,
    groupTitles,
    groupOrder,
  });
  if (nodesAndEdges.outcome) return nodesAndEdges.outcome;
  const { rawEdges, membersByGroup } = nodesAndEdges;

  return layOutFlowGraph({
    dir,
    nodeMap,
    classDefs,
    nodeClassAssignments,
    directNodeStyles,
    groupTitles,
    groupOrder,
    rawEdges,
    membersByGroup,
  });
}

export type MermaidDiagramHandle = {
  exportSvgString: () => string;
  exportPngBlob: () => Promise<Blob>;
  exportJpegBlob: () => Promise<Blob>;
};

const SVG_CSS_VAR_FALLBACKS: Record<string, string> = {
  "--bg": "#ffffff",
  "--card": "#ffffff",
  "--text": "#0f172a",
  "--muted-text": "#64748b",
  "--line-strong": "#cbd5e1",
  "--brand-accent": "#2563eb",
};

function buildStandaloneSvg(
  svg: SVGSVGElement,
  includeBackground: boolean,
): { xml: string; width: number; height: number } {
  const cs = typeof window !== "undefined" ? window.getComputedStyle(svg) : null;
  const resolved: Record<string, string> = {};
  for (const [k, fallback] of Object.entries(SVG_CSS_VAR_FALLBACKS)) {
    const v = cs?.getPropertyValue(k).trim();
    resolved[k] = v || fallback;
  }
  const clone = svg.cloneNode(true) as SVGSVGElement;
  if (!clone.getAttribute("xmlns")) {
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  }
  const fontFamily = cs?.fontFamily?.trim() || 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  clone.setAttribute("font-family", fontFamily);
  const width = Number(svg.getAttribute("width")) || svg.viewBox?.baseVal?.width || 800;
  const height = Number(svg.getAttribute("height")) || svg.viewBox?.baseVal?.height || 400;
  if (includeBackground) {
    const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    bgRect.setAttribute("width", String(width));
    bgRect.setAttribute("height", String(height));
    bgRect.setAttribute("fill", resolved["--bg"] || "#ffffff");
    clone.insertBefore(bgRect, clone.firstChild);
  }
  let xml = new XMLSerializer().serializeToString(clone);
  xml = xml.replace(/var\((--[a-zA-Z0-9-]+)\)/g, (_, name: string) => resolved[name] ?? "#64748b");
  return { xml, width, height };
}

async function rasterizeSvgToBlob(svg: SVGSVGElement, mimeType: "image/png" | "image/jpeg"): Promise<Blob> {
  const { xml, width, height } = buildStandaloneSvg(svg, true);
  const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not render diagram image."));
      el.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas export is unavailable in this browser.");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode diagram image."))),
        mimeType,
        mimeType === "image/jpeg" ? 0.92 : undefined,
      );
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

type FlowchartStageProps = {
  title: string | undefined;
  parsed: {
    kind: "flow";
    dir: "LR" | "TD";
    width: number;
    height: number;
    groups: FlowGroup[];
    nodes: FlowNode[];
    edges: FlowEdge[];
  };
  svgRef: RefObject<SVGSVGElement | null>;
};

function FlowchartStage({ title, parsed, svgRef }: FlowchartStageProps) {
  return (
    <div className="mermaid-stage">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${parsed.width} ${parsed.height}`}
        width={parsed.width}
        height={parsed.height}
        role="img"
        aria-label={title || "Flow diagram"}
      >
        <defs>
          <marker
            id="mmd-arr"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--muted-text)" />
          </marker>
        </defs>
        {parsed.groups.map((g) => (
          <g key={g.id}>
            <rect
              x={g.x}
              y={g.y}
              width={g.w}
              height={g.h}
              rx={10}
              fill="none"
              stroke="var(--line-strong)"
              strokeWidth={1.2}
              strokeDasharray="6 4"
              opacity={0.7}
            />
            <text x={g.x + 10} y={g.y + 16} fontSize={11} fontWeight={600} fill="var(--muted-text)">
              {g.title}
            </text>
          </g>
        ))}
        {parsed.edges.map((e, idx) => (
          <g key={idx}>
            <path
              d={e.path}
              fill="none"
              stroke="var(--muted-text)"
              strokeWidth={1.6}
              strokeDasharray={e.dashed ? "5 4" : undefined}
              markerEnd={e.undirected ? undefined : "url(#mmd-arr)"}
            />
            {e.label && (
              <text x={e.lx} y={e.ly} textAnchor="middle" fontSize={10.5} fill="var(--muted-text)">
                {e.label}
              </text>
            )}
          </g>
        ))}
        {parsed.nodes.map((n) => {
          const lineH = 16;
          const startY = n.y + n.h / 2 - ((n.lines.length - 1) * lineH) / 2 + 4;
          const hasCustomSurface = Boolean(n.style?.fill && n.style?.color);
          const fill = hasCustomSurface ? n.style!.fill! : "var(--card)";
          const stroke =
            n.style?.stroke || (n.shape === "diamond" ? "var(--brand-accent)" : "var(--line-strong)");
          const primaryText = hasCustomSurface ? n.style!.color! : "var(--text)";
          const secondaryText = hasCustomSurface ? n.style!.color! : "var(--muted-text)";
          return (
            <g key={n.id}>
              {n.shape === "diamond" ? (
                <polygon
                  points={`${n.x + n.w / 2},${n.y - 4} ${n.x + n.w + 4},${n.y + n.h / 2} ${n.x + n.w / 2},${n.y + n.h + 4} ${n.x - 4},${n.y + n.h / 2}`}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={1.5}
                />
              ) : (
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={n.shape === "round" ? 22 : n.shape === "db" ? 12 : 8}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={1.4}
                />
              )}
              <text x={n.x + n.w / 2} y={startY} textAnchor="middle" fontSize={11.5} fill={primaryText}>
                {n.lines.map((line, idx) => (
                  <tspan
                    key={idx}
                    x={n.x + n.w / 2}
                    dy={idx === 0 ? 0 : lineH}
                    fontWeight={idx === 0 ? 600 : 400}
                    fill={idx === 0 ? primaryText : secondaryText}
                    opacity={hasCustomSurface && idx > 0 ? 0.88 : 1}
                  >
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

type PieChartStageProps = {
  title: string | undefined;
  parsed: { kind: "sequence"; width: number; height: number; actors: SeqActor[]; messages: SeqMsg[] };
  svgRef: RefObject<SVGSVGElement | null>;
};

function PieChartStage({ title, parsed, svgRef }: PieChartStageProps) {
  return (
    <div className="mermaid-stage">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${parsed.width} ${parsed.height}`}
        width={parsed.width}
        height={parsed.height}
        role="img"
        aria-label={title || "Sequence diagram"}
      >
        <defs>
          <marker
            id="mmd-seq-arr"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--brand-accent)" />
          </marker>
        </defs>
        {parsed.actors.map((a) => (
          <g key={a.id}>
            <line
              x1={a.x}
              y1={46}
              x2={a.x}
              y2={parsed.height - 16}
              stroke="var(--line-strong)"
              strokeDasharray="4 4"
            />
            <rect
              x={a.x - 62}
              y={12}
              width={124}
              height={32}
              rx={8}
              fill="var(--card)"
              stroke="var(--line-strong)"
            />
            <text x={a.x} y={32} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--text)">
              {a.label}
            </text>
          </g>
        ))}
        {parsed.messages.map((m, idx) => (
          <g key={idx}>
            <line
              x1={m.fromX}
              y1={m.y}
              x2={m.toX}
              y2={m.y}
              stroke="var(--brand-accent)"
              strokeWidth={1.6}
              strokeDasharray={m.dashed ? "5 4" : undefined}
              markerEnd="url(#mmd-seq-arr)"
            />
            <text x={(m.fromX + m.toX) / 2} y={m.y - 7} textAnchor="middle" fontSize={11} fill="var(--text)">
              {m.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export const MermaidDiagram = forwardRef<MermaidDiagramHandle, { code: string; title?: string }>(
  function MermaidDiagram({ code, title }, ref) {
    const parsed = useMemo(() => parseMermaid(code), [code]);
    const fileSlug =
      (title || "diagram")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "diagram";
    const svgRef = useRef<SVGSVGElement>(null);
    useImperativeHandle(
      ref,
      () => ({
        exportSvgString() {
          if (!svgRef.current) throw new Error("Diagram preview is not rendered.");
          return buildStandaloneSvg(svgRef.current, true).xml;
        },
        async exportPngBlob() {
          if (!svgRef.current) throw new Error("Diagram preview is not rendered.");
          return await rasterizeSvgToBlob(svgRef.current, "image/png");
        },
        async exportJpegBlob() {
          if (!svgRef.current) throw new Error("Diagram preview is not rendered.");
          return await rasterizeSvgToBlob(svgRef.current, "image/jpeg");
        },
      }),
      [],
    );
    const exportSvg = () => {
      const svg = svgRef.current;
      if (!svg) return;
      const { xml } = buildStandaloneSvg(svg, true);
      triggerBlobDownload(new Blob([xml], { type: "image/svg+xml;charset=utf-8" }), `${fileSlug}.svg`);
    };
    const exportRaster = async (fmt: "png" | "jpeg") => {
      const svg = svgRef.current;
      if (!svg) return;
      try {
        const blob = await rasterizeSvgToBlob(svg, fmt === "jpeg" ? "image/jpeg" : "image/png");
        triggerBlobDownload(blob, `${fileSlug}.${fmt === "jpeg" ? "jpg" : "png"}`);
      } catch (err) {
        toast.error((err as Error).message || `Could not export ${fmt.toUpperCase()}.`);
      }
    };
    const [showSource, setShowSource] = useState(false);
    return (
      <div className="mermaid-card" data-testid="conclave-mermaid">
        <div className="chart-head">
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <GitFork size={14} color="var(--brand-accent)" />
            <b className="chart-title">{title || "Diagram"}</b>
            <span className="chart-kind">{parsed.kind === "raw" ? "mermaid" : parsed.kind}</span>
          </div>
          <div className="chart-actions">
            <button className="btn small" type="button" onClick={() => setShowSource((v) => !v)}>
              <Code2 size={13} />
              {showSource ? "Diagram" : "Source"}
            </button>
            {!showSource && parsed.kind !== "raw" && (
              <>
                <button className="btn small" type="button" onClick={() => void exportRaster("png")}>
                  PNG
                </button>
                <button className="btn small" type="button" onClick={() => void exportRaster("jpeg")}>
                  JPEG
                </button>
                <button className="btn small" type="button" onClick={exportSvg}>
                  SVG
                </button>
              </>
            )}
          </div>
        </div>

        {showSource || parsed.kind === "raw" ? (
          <pre className="sandbox-source" style={{ marginTop: 8 }}>
            <code>{code}</code>
          </pre>
        ) : parsed.kind === "flow" ? (
          <FlowchartStage title={title} parsed={parsed} svgRef={svgRef} />
        ) : (
          <PieChartStage title={title} parsed={parsed} svgRef={svgRef} />
        )}
      </div>
    );
  },
);
