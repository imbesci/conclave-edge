import type { ParsedFlowNode, ParsedFlowEdge, NodeStyle, ParsedMermaid } from "./mermaid-diagram-types";
import { placeFlowNodes } from "./place-flow-nodes";

export type LayOutFlowGraphOptions = {
  dir: "LR" | "TD";
  nodeMap: Map<string, ParsedFlowNode>;
  classDefs: Map<string, NodeStyle>;
  nodeClassAssignments: Map<string, string>;
  directNodeStyles: Map<string, NodeStyle>;
  groupTitles: Map<string, string>;
  groupOrder: string[];
  rawEdges: ParsedFlowEdge[];
  membersByGroup: Map<string, string[]>;
};
function rankFlowNodes(
  nodeMap: Map<string, ParsedFlowNode>,
  groupOrder: string[],
  membersByGroup: Map<string, string[]>,
  rankEdges: { from: string; to: string }[],
) {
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
  return byRank;
}

export function layOutFlowGraph({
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

  const byRank = rankFlowNodes(nodeMap, groupOrder, membersByGroup, rankEdges);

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
