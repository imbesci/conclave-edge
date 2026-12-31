import { Badge } from "@/components/ui/Badge";
import type { LineageGraph } from "@/lib/api";
import { type Node, type Edge, Background, Controls, ReactFlow } from "@xyflow/react";
import type { Dispatch, SetStateAction } from "react";
import { LABELS } from "./lineage-constants";

type LineageGraphViewProps = {
  isDark: boolean;
  graph: LineageGraph;
  mode: "list" | "graph";
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  grouped: {
    kind: string;
    label: string;
    nodes: { [k: string]: any; id: string; kind: string; title: string }[];
  }[];
  flowData: { nodes: Node[]; edges: Edge[] };
  selectedNode: { [k: string]: any; id: string; kind: string; title: string } | undefined;
};

type LineageGroupsProps = {
  graph: LineageGraph;
  grouped: {
    kind: string;
    label: string;
    nodes: { [k: string]: any; id: string; kind: string; title: string }[];
  }[];
};

function LineageGroups({ graph, grouped }: LineageGroupsProps) {
  return (
    <>
      {grouped.map((group) => (
        <div
          key={group.kind}
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "12px 14px",
            background: "var(--panel)",
          }}
        >
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: "var(--muted-text)",
              marginBottom: 8,
            }}
          >
            {group.label}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {group.nodes.map((n) => (
              <div
                key={n.id}
                className="row"
                style={{ margin: 0, justifyContent: "space-between", flexWrap: "wrap" }}
              >
                <span>
                  <b>{n.title}</b>
                </span>
                {n["label"] ? (
                  <span className="mono" style={{ fontSize: 11 }}>
                    all={n["label"].all_of.join(",") || "∅"} any=
                    {n["label"].any_of.join(",") || "∅"}
                  </span>
                ) : n["requested_by"] ? (
                  <span className="lbl">by {n["requested_by"]}</span>
                ) : n["approver"] ? (
                  <span className="lbl">approver: {n["approver"]}</span>
                ) : n["session_id"] || n["sandbox_id"] ? (
                  <span className="mono" style={{ fontSize: 11 }}>
                    {n["session_id"] ?? n["sandbox_id"]}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ))}

      {graph.edges.length > 0 && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10 }}>
          <div className="lbl" style={{ fontWeight: 600, marginBottom: 6 }}>
            Flow edges
          </div>
          <div className="mono" style={{ fontSize: 12, lineHeight: 1.6 }}>
            {graph.edges.map((e, i) => (
              <div key={i}>
                {e.from} —[{e.relation}]→ {e.to}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function LineageGraphView({
  isDark,
  graph,
  mode,
  setSelectedNodeId,
  grouped,
  flowData,
  selectedNode,
}: LineageGraphViewProps) {
  return (
    <>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span className="lbl">
          {graph.nodes.length} records, {graph.edges.length} links. Select one to see its details.
        </span>
        {graph.compliance_view && <Badge variant="accent">Compliance full view</Badge>}
      </div>

      {mode === "graph" ? (
        <>
          <div className="lineage-flow-box">
            <ReactFlow
              nodes={flowData.nodes}
              edges={flowData.edges}
              colorMode={isDark ? "dark" : "light"}
              fitView
              fitViewOptions={{ padding: 0.22 }}
              nodesDraggable={false}
              nodesConnectable={false}
              onNodeClick={(_ev, node) => setSelectedNodeId(node.id)}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={18} size={1} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </div>
          {selectedNode && (
            <div className="card" style={{ padding: "10px 12px", fontSize: 12.5 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <b>{selectedNode.title}</b>
                <Badge variant="outline">{LABELS[selectedNode.kind] ?? selectedNode.kind}</Badge>
              </div>
              <div className="mono" style={{ fontSize: 11.5, marginTop: 4 }}>
                id: {selectedNode.id}
                {selectedNode["label"]
                  ? ` · all=${selectedNode["label"].all_of.join(",") || "∅"} · any=${selectedNode["label"].any_of.join(",") || "∅"}`
                  : ""}
                {selectedNode["requested_by"] ? ` · by ${selectedNode["requested_by"]}` : ""}
                {selectedNode["approver"] ? ` · approver ${selectedNode["approver"]}` : ""}
              </div>
            </div>
          )}
        </>
      ) : (
        <LineageGroups graph={graph} grouped={grouped} />
      )}
    </>
  );
}
