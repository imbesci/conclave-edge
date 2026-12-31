import "@xyflow/react/dist/style.css";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { Plus, Star } from "lucide-react";
import { useMemo } from "react";

import { useTheme } from "@/lib/interface/theme";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";

import { useBuilder } from "./context";
import { ItemEditor } from "./items/ItemEditors";
import { layoutMap, type MapNode } from "./model/layout-map";
import { itemAt, itemKey, sameItem } from "./model/item-lookup";
import { type ItemKind, type ItemRef } from "./model/model-types";

const COLUMN = 224;
const ROW = 88;

type BoxData = { node: MapNode; value: string; open: boolean; wrong: boolean; stale: boolean };
type BoxNode = Node<BoxData, "box">;

function Box({ data }: NodeProps<BoxNode>) {
  const { node, value, open, wrong, stale } = data;
  const kind = node.isResult ? "Result" : node.ref.kind;
  return (
    <div
      className={cn("cb-node", node.isResult && "is-result", wrong && "is-wrong", open && "is-open")}
      data-testid={`builder-map-${node.ref.kind}`}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="cb-node-kind">
        <span className="inline-flex items-center gap-1">
          {node.headline && <Star size={9} fill="currentColor" />}
          {kind}
        </span>
        {wrong && <span className="cb-dot" />}
      </div>
      <div className="cb-node-label">{node.label || node.name}</div>
      {value && <div className={cn("cb-node-value", stale && "opacity-50")}>{value}</div>}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

const NODE_TYPES = { box: Box };
const ADD: { kind: ItemKind; label: string }[] = [
  { kind: "input", label: "Input" },
  { kind: "table", label: "Table" },
  { kind: "step", label: "Step" },
];

export function FlowMap() {
  const b = useBuilder();
  const { isDark } = useTheme();
  const { doc, selected } = b;
  const layout = useMemo(() => layoutMap(doc), [doc]);
  const stale = b.validation?.valid === false;

  const { nodes, edges } = useMemo(() => {
    const idOf = new Map(layout.nodes.map((n) => [n.name, itemKey(n.ref)]));
    const openId = selected ? itemKey(selected) : "";
    const nodes: BoxNode[] = layout.nodes.map((node) => ({
      id: itemKey(node.ref),
      type: "box",
      position: { x: node.column * COLUMN, y: node.row * ROW },
      data: {
        node,
        value:
          node.ref.kind === "table"
            ? `${doc.tables?.[node.ref.index]?.keys.length ?? 0} rows`
            : (b.valueOf(node.name) ?? ""),
        open: sameItem(selected, node.ref),
        wrong: b.issues.byItem.has(itemKey(node.ref)),
        stale: stale && node.ref.kind === "step",
      },
    }));
    const edges: Edge[] = layout.edges.map((e) => {
      const [source, target] = [idOf.get(e.from)!, idOf.get(e.to)!];
      const lit = source === openId || target === openId;
      return {
        id: `${source}>${target}`,
        source,
        target,
        zIndex: lit ? 1 : 0,
        style: { stroke: lit ? "var(--brand-accent)" : "var(--line-strong)", strokeWidth: lit ? 2 : 1.25 },
      };
    });
    return { nodes, edges };
  }, [layout, selected, doc.tables, b.valueOf, b.issues, stale]);

  const shape = layout.nodes.map((n) => `${n.column}.${n.row.toFixed(2)}`).join(" ");
  const tall = Math.max(...layout.nodes.map((n) => n.row)) + 1;
  const add = (kind: ItemKind) => b.select(b.add(kind));
  const open: ItemRef | null = selected && itemAt(doc, selected) ? selected : null;

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="builder-map">
      <div className="flex flex-wrap items-center gap-2">
        {ADD.map(({ kind, label }) => (
          <Button key={kind} size="sm" data-testid={`builder-map-add-${kind}`} onClick={() => add(kind)}>
            <Plus size={12} /> {label}
          </Button>
        ))}
        <span className="ml-auto text-[12.5px] text-[var(--muted-text)]">
          A line shows what each step reads. Select a box to edit it.
        </span>
      </div>
      <div className="cb-map" style={{ height: Math.min(620, Math.max(300, tall * ROW + 70)) }}>
        <ReactFlow
          key={shape}
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          colorMode={isDark ? "dark" : "light"}
          fitView
          fitViewOptions={{ padding: 0.08, maxZoom: 1, minZoom: 0.7 }}
          minZoom={0.25}
          maxZoom={1.5}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable
          edgesFocusable={false}
          zoomOnScroll={false}
          preventScrolling={false}
          proOptions={{ hideAttribution: true }}
          onNodeClick={(_, node) => b.select((node as BoxNode).data.node.ref)}
          onPaneClick={() => b.select(null)}
        >
          <Background gap={18} size={1} />
          <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>
      </div>
      {open ? (
        <div className="cb-list">
          <div className="cb-row is-open">
            <ItemEditor key={itemKey(open)} item={open} />
          </div>
        </div>
      ) : (
        <p className="m-0 rounded-xl border border-dashed border-[var(--line-strong)] px-4 py-5 text-center text-[13px] text-[var(--muted-text)]">
          Nothing selected. Select a box to change its name, its formula or how it is shown.
        </p>
      )}
    </div>
  );
}
