import { SegmentedControl } from "@/components/affectui/segmented-control";
import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { Button } from "@/components/ui/Button";
import type { LineageGraph } from "@/lib/api";
import type { Node, Edge } from "@xyflow/react";
import { GitFork, List, Shield, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { LineageGraphView } from "./LineageGraphView";

export type LineagePanelProps = {
  onClose: () => void;
  isDark: boolean;
  graph: LineageGraph | undefined;
  error: string | undefined;
  mode: "list" | "graph";
  setMode: Dispatch<SetStateAction<"list" | "graph">>;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  grouped: {
    kind: string;
    label: string;
    nodes: { [k: string]: any; id: string; kind: string; title: string }[];
  }[];
  flowData: { nodes: Node[]; edges: Edge[] };
  selectedNode: { [k: string]: any; id: string; kind: string; title: string } | undefined;
};
export function LineagePanel({
  onClose,
  isDark,
  graph,
  error,
  mode,
  setMode,
  setSelectedNodeId,
  grouped,
  flowData,
  selectedNode,
}: LineagePanelProps) {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="How this was made" onClick={onClose}>
      <div
        className="dialog"
        style={{ maxWidth: 920, maxHeight: "88vh", overflowY: "auto" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <h2 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Shield size={17} color="var(--brand-accent)" />
            How this was made
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <SegmentedControl<"graph" | "list">
              size="sm"
              variant="tray"
              aria-label="Show as"
              value={mode}
              onChange={(next) => setMode(next)}
              options={[
                { value: "graph", label: "Graph", icon: <GitFork size={12} /> },
                { value: "list", label: "List", icon: <List size={12} /> },
              ]}
            />
            <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
              <X size={15} />
            </Button>
          </div>
        </div>

        {error ? (
          <div className="alert-box">{error}</div>
        ) : graph ? (
          <LineageGraphView
            isDark={isDark}
            graph={graph}
            mode={mode}
            setSelectedNodeId={setSelectedNodeId}
            grouped={grouped}
            flowData={flowData}
            selectedNode={selectedNode}
          />
        ) : (
          <div style={{ padding: "8px 0" }}>
            <ThinkingState
              status="thinking"
              title="Tracing lineage"
              showTimer={false}
              variant="minimal"
              collapsible={false}
              steps={[
                { id: "graph", label: "Tracing provenance and resolving lineage graph…", status: "active" },
              ]}
            />
          </div>
        )}

        <div className="actions">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
