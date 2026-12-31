export type NodeStyle = {
  fill?: string;
  stroke?: string;
  color?: string;
};
export type FlowNode = {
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
export type FlowGroup = {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
};
export type FlowEdge = {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
  undirected: boolean;
  path: string;
  lx: number;
  ly: number;
};
export type SeqActor = { id: string; label: string; x: number };
export type SeqMsg = { fromX: number; toX: number; y: number; label: string; dashed: boolean };
export type ParsedMermaid =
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
