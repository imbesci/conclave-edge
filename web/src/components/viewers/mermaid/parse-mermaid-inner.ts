import { layOutFlowGraph } from "./lay-out-flow-graph";
import { collectNodesAndEdges } from "./collect-nodes-and-edges";
import { MAX_LINE_CHARS } from "./mermaid-diagram-constants";
import type { ParsedMermaid, SeqActor, SeqMsg, FlowNode, NodeStyle } from "./mermaid-diagram-types";

export function stripFrontmatterAndDirectives(raw: string): string {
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
export function parseMermaidInner(source: string): ParsedMermaid {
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
