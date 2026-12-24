import { Code2, GitFork } from "lucide-react";
import { useMemo, useRef, useState } from "react";

type FlowNode = {
  id: string;
  label: string;
  shape: "rect" | "round" | "diamond" | "db";
  rank: number;
  lane: number;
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
  path: string;
  lx: number;
  ly: number;
};

type SeqActor = { id: string; label: string; x: number };
type SeqMsg = { fromX: number; toX: number; y: number; label: string; dashed: boolean };

type ParsedMermaid =
  | { kind: "flow"; dir: "LR" | "TD"; width: number; height: number; nodes: FlowNode[]; edges: FlowEdge[] }
  | { kind: "sequence"; width: number; height: number; actors: SeqActor[]; messages: SeqMsg[] }
  | { kind: "raw"; source: string; reason?: string };

const MAX_MERMAID_CHARS = 50_000;
const MAX_LINE_CHARS = 2000;

function parseNodeToken(raw: string): { id: string; label: string; shape: FlowNode["shape"] } | null {
  const s = raw.trim();
  if (!s) return null;
  let idEnd = 0;
  while (idEnd < s.length && /[A-Za-z0-9_-]/.test(s[idEnd]!)) idEnd++;
  if (idEnd === 0) return null;
  const id = s.slice(0, idEnd);
  const rest = s.slice(idEnd).trim();
  if (!rest) return { id, label: id, shape: "rect" };

  const stripQuotes = (v: string) => v.trim().replace(/^["']|["']$/g, "");
  if (rest.startsWith("[(") && rest.endsWith(")]")) return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "db" };
  if (rest.startsWith("([") && rest.endsWith("])")) return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "round" };
  if (rest.startsWith("((") && rest.endsWith("))")) return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "round" };
  if (rest.startsWith("{") && rest.endsWith("}")) return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "diamond" };
  if (rest.startsWith("(") && rest.endsWith(")")) return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "round" };
  if (rest.startsWith("[") && rest.endsWith("]")) return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "rect" };
  return null;
}

function parseFlowChain(line: string): { nodes: string[]; edges: { label: string; dashed: boolean }[] } | null {
  const n = line.length;
  const nodes: string[] = [];
  const edges: { label: string; dashed: boolean }[] = [];
  let segStart = 0;
  let i = 0;
  let depthSquare = 0;
  let depthParen = 0;
  let depthCurly = 0;
  let inQuote: string | null = null;

  const isBalanced = () => depthSquare === 0 && depthParen === 0 && depthCurly === 0 && !inQuote;

  while (i < n) {
    const ch = line[i]!;
    if (inQuote) {
      if (ch === inQuote && line[i - 1] !== "\\") inQuote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      i++;
      continue;
    }
    if (ch === "[") { depthSquare++; i++; continue; }
    if (ch === "]") { depthSquare = Math.max(0, depthSquare - 1); i++; continue; }
    if (ch === "(") { depthParen++; i++; continue; }
    if (ch === ")") { depthParen = Math.max(0, depthParen - 1); i++; continue; }
    if (ch === "{") { depthCurly++; i++; continue; }
    if (ch === "}") { depthCurly = Math.max(0, depthCurly - 1); i++; continue; }

    if (isBalanced()) {
      const rest = line.slice(i);
      const mPipe = /^(-+\.+-+>|-+>|==+>|---+)\s*\|([^|\n]{0,120})\|/.exec(rest);
      const mPlain = /^(-+\.+-+>|-+>|==+>|---+)/.exec(rest);
      const mInline = /^--\s+([^-\n]{1,120}?)\s+-->/.exec(rest);
      const mDashInline = /^-\.\s+([^.\n]{1,120}?)\s+\.->/.exec(rest);

      let matchedLen = 0;
      let label = "";
      let dashed = false;
      if (mPipe) {
        matchedLen = mPipe[0].length;
        label = mPipe[2]!.trim();
        dashed = mPipe[1]!.includes(".");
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
      }

      if (matchedLen > 0) {
        const left = line.slice(segStart, i).trim();
        if (!left) return null;
        nodes.push(left);
        edges.push({ label, dashed });
        i += matchedLen;
        segStart = i;
        continue;
      }
    }
    i++;
  }

  if (edges.length === 0) return null;
  const tail = line.slice(segStart).trim();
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
  const lines = source
    .replace(/\r\n/g, "\n")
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

  const nodeMap = new Map<string, { id: string; label: string; shape: FlowNode["shape"] }>();
  const rawEdges: { from: string; to: string; label: string; dashed: boolean }[] = [];

  const upsert = (tok: { id: string; label: string; shape: FlowNode["shape"] }) => {
    const existing = nodeMap.get(tok.id);
    if (!existing) nodeMap.set(tok.id, tok);
    else if (existing.label === existing.id && tok.label !== tok.id) nodeMap.set(tok.id, tok);
  };

  for (const ln of lines.slice(1)) {
    if (ln.length > MAX_LINE_CHARS) continue;
    if (/^(?:subgraph|end|style|classDef|class|linkStyle|click)\b/i.test(ln)) continue;
    const chain = parseFlowChain(ln);
    if (chain) {
      const parsedNodes = chain.nodes.map(parseNodeToken);
      if (parsedNodes.some((n) => !n)) return { kind: "raw", source };
      for (const pn of parsedNodes) upsert(pn!);
      for (let k = 0; k < chain.edges.length; k++) {
        rawEdges.push({
          from: parsedNodes[k]!.id,
          to: parsedNodes[k + 1]!.id,
          label: chain.edges[k]!.label,
          dashed: chain.edges[k]!.dashed,
        });
      }
    } else {
      const single = parseNodeToken(ln);
      if (single) upsert(single);
    }
  }

  if (!nodeMap.size) return { kind: "raw", source };

  // Topological rank assignment
  const ranks = new Map<string, number>();
  for (const id of nodeMap.keys()) ranks.set(id, 0);
  for (let pass = 0; pass < nodeMap.size; pass++) {
    let changed = false;
    for (const e of rawEdges) {
      const rFrom = ranks.get(e.from) ?? 0;
      const rTo = ranks.get(e.to) ?? 0;
      if (rTo <= rFrom && e.from !== e.to) {
        ranks.set(e.to, Math.min(rFrom + 1, nodeMap.size));
        changed = true;
      }
    }
    if (!changed) break;
  }

  const byRank = new Map<number, string[]>();
  for (const [id, r] of ranks) {
    const arr = byRank.get(r) ?? [];
    arr.push(id);
    byRank.set(r, arr);
  }

  const nodeW = 156;
  const nodeH = 44;
  const gapX = dir === "LR" ? 210 : 186;
  const gapY = dir === "LR" ? 74 : 92;

  const nodes: FlowNode[] = [];
  const nodeById = new Map<string, FlowNode>();
  let maxX = 0;
  let maxY = 0;

  for (const [rank, ids] of [...byRank.entries()].sort((a, b) => a[0] - b[0])) {
    ids.forEach((id, lane) => {
      const meta = nodeMap.get(id)!;
      const w = Math.max(nodeW, Math.min(230, meta.label.length * 7.4 + 28));
      const x = dir === "LR" ? 28 + rank * gapX : 28 + lane * gapX;
      const y = dir === "LR" ? 28 + lane * gapY : 28 + rank * gapY;
      const node: FlowNode = { ...meta, rank, lane, x, y, w, h: nodeH };
      nodes.push(node);
      nodeById.set(id, node);
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + nodeH);
    });
  }

  const edges: FlowEdge[] = rawEdges
    .map((e) => {
      const a = nodeById.get(e.from);
      const b = nodeById.get(e.to);
      if (!a || !b) return null;
      if (dir === "LR") {
        const x1 = a.x + a.w;
        const y1 = a.y + a.h / 2;
        const x2 = b.x;
        const y2 = b.y + b.h / 2;
        const cx = (x1 + x2) / 2;
        return { ...e, path: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`, lx: cx, ly: (y1 + y2) / 2 - 6 };
      }
      const x1 = a.x + a.w / 2;
      const y1 = a.y + a.h;
      const x2 = b.x + b.w / 2;
      const y2 = b.y;
      const cy = (y1 + y2) / 2;
      return { ...e, path: `M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}`, lx: (x1 + x2) / 2, ly: cy - 4 };
    })
    .filter((x): x is FlowEdge => Boolean(x));

  return { kind: "flow", dir, width: Math.max(360, maxX + 36), height: Math.max(160, maxY + 36), nodes, edges };
}

export function MermaidDiagram({ code, title }: { code: string; title?: string }) {
  const parsed = useMemo(() => parseMermaid(code), [code]);
  const [showSource, setShowSource] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const exportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title || "diagram").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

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
            <button className="btn small" type="button" onClick={exportSvg}>
              SVG
            </button>
          )}
        </div>
      </div>

      {showSource || parsed.kind === "raw" ? (
        <pre className="sandbox-source" style={{ marginTop: 8 }}>
          <code>{code}</code>
        </pre>
      ) : parsed.kind === "flow" ? (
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
              <marker id="mmd-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--muted-text)" />
              </marker>
            </defs>
            {parsed.edges.map((e, idx) => (
              <g key={idx}>
                <path
                  d={e.path}
                  fill="none"
                  stroke="var(--muted-text)"
                  strokeWidth={1.6}
                  strokeDasharray={e.dashed ? "5 4" : undefined}
                  markerEnd="url(#mmd-arr)"
                />
                {e.label && (
                  <text x={e.lx} y={e.ly} textAnchor="middle" fontSize={10.5} fill="var(--muted-text)">
                    {e.label}
                  </text>
                )}
              </g>
            ))}
            {parsed.nodes.map((n) => (
              <g key={n.id}>
                {n.shape === "diamond" ? (
                  <polygon
                    points={`${n.x + n.w / 2},${n.y - 4} ${n.x + n.w + 4},${n.y + n.h / 2} ${n.x + n.w / 2},${n.y + n.h + 4} ${n.x - 4},${n.y + n.h / 2}`}
                    fill="var(--card)"
                    stroke="var(--brand-accent)"
                    strokeWidth={1.5}
                  />
                ) : (
                  <rect
                    x={n.x}
                    y={n.y}
                    width={n.w}
                    height={n.h}
                    rx={n.shape === "round" ? 22 : n.shape === "db" ? 12 : 8}
                    fill="var(--card)"
                    stroke="var(--line-strong)"
                    strokeWidth={1.4}
                  />
                )}
                <text
                  x={n.x + n.w / 2}
                  y={n.y + n.h / 2 + 4}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={550}
                  fill="var(--text)"
                >
                  {n.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      ) : (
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
              <marker id="mmd-seq-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--brand-accent)" />
              </marker>
            </defs>
            {parsed.actors.map((a) => (
              <g key={a.id}>
                <line x1={a.x} y1={46} x2={a.x} y2={parsed.height - 16} stroke="var(--line-strong)" strokeDasharray="4 4" />
                <rect x={a.x - 62} y={12} width={124} height={32} rx={8} fill="var(--card)" stroke="var(--line-strong)" />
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
      )}
    </div>
  );
}
