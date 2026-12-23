import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  signal,
  viewChild,
} from "@angular/core";

import { IconComponent } from "./ui";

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
  // Find the first shape delimiter outside quotes.
  let idEnd = 0;
  while (idEnd < s.length && /[A-Za-z0-9_-]/.test(s[idEnd]!)) idEnd++;
  if (idEnd === 0) return null;
  const id = s.slice(0, idEnd);
  const rest = s.slice(idEnd).trim();
  if (!rest) return { id, label: id, shape: "rect" };

  const stripQuotes = (v: string) => v.trim().replace(/^["']|["']$/g, "");
  if (rest.startsWith("[(") && rest.endsWith(")]")) {
    return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "db" };
  }
  if (rest.startsWith("([") && rest.endsWith("])")) {
    return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "round" };
  }
  if (rest.startsWith("((") && rest.endsWith("))")) {
    return { id, label: stripQuotes(rest.slice(2, -2)) || id, shape: "round" };
  }
  if (rest.startsWith("{") && rest.endsWith("}")) {
    return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "diamond" };
  }
  if (rest.startsWith("(") && rest.endsWith(")")) {
    return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "round" };
  }
  if (rest.startsWith("[") && rest.endsWith("]")) {
    return { id, label: stripQuotes(rest.slice(1, -1)) || id, shape: "rect" };
  }
  return null;
}

/**
 * Linear-time O(N) edge tokenizer for Mermaid flowchart lines (M11):
 * - Immune to catastrophic regex backtracking on long whitespace lines.
 * - Handles chained edges (`A --> B --> C`), inline labels (`A -- yes --> B`),
 *   pipe labels (`A -->|yes| B`), dashed arrows (`-.->`, `-. yes .->`), and thick arrows (`==>`).
 * - Returns null on unrecognized syntax so the renderer falls back to raw source instead of drawing a wrong diagram.
 */
function parseFlowChain(
  line: string,
): { nodes: string[]; edges: { label: string; dashed: boolean }[] } | null {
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
      // Check `-.->`, `-->`, `==>`, `---`
      let arrowLen = 0;
      let dashed = false;
      let label = "";

      if (line.startsWith("-.->", i)) {
        arrowLen = 4;
        dashed = true;
      } else if (
        line.startsWith("-->", i) ||
        line.startsWith("==>", i) ||
        line.startsWith("---", i) ||
        line.startsWith("--o", i) ||
        line.startsWith("--x", i)
      ) {
        arrowLen = 3;
      } else if (line.startsWith("--", i) && !line.startsWith("---", i)) {
        // Inline label form: `A -- yes --> B`, `A--yes-->B`, `A -- yes --- B` (stop at earliest terminator
        // and refuse labels containing another arrow or brackets so chained statements never collapse A->C).
        const idxArrow = line.indexOf("-->", i + 2);
        const idxLine = line.indexOf("---", i + 2);
        let endArrow = -1;
        if (idxArrow !== -1 && (idxLine === -1 || idxArrow < idxLine)) {
          endArrow = idxArrow;
        } else if (idxLine !== -1) {
          endArrow = idxLine;
        }
        if (endArrow !== -1) {
          const between = line.slice(i + 2, endArrow);
          if (!/(?:-->|---|-\.->|==>|--o|--x|[\[\](){}])/.test(between)) {
            label = between.trim();
            arrowLen = endArrow + 3 - i;
          }
        }
      } else if (line.startsWith("-.", i) && !line.startsWith("-.->", i)) {
        const endArrow = line.indexOf(".->", i + 2);
        if (endArrow !== -1) {
          const between = line.slice(i + 2, endArrow);
          if (!/(?:-->|---|-\.->|==>|--o|--x|[\[\](){}])/.test(between)) {
            label = between.trim();
            dashed = true;
            arrowLen = endArrow + 3 - i;
          }
        }
      }

      if (arrowLen > 0) {
        const left = line.slice(segStart, i).trim();
        if (!left) return null;
        nodes.push(left);
        let after = i + arrowLen;
        while (after < n && line[after] === " ") after++;
        // Optional `|label|` right after arrow
        if (!label && after < n && line[after] === "|") {
          const closePipe = line.indexOf("|", after + 1);
          if (closePipe === -1) return null;
          label = line.slice(after + 1, closePipe).trim();
          after = closePipe + 1;
        }
        edges.push({ label, dashed });
        segStart = after;
        i = after;
        continue;
      }
    }
    i++;
  }

  if (!isBalanced()) return null;
  const tail = line.slice(segStart).trim();
  if (!tail) return null;
  nodes.push(tail);
  return { nodes, edges };
}

function parseMermaid(src: string): ParsedMermaid {
  if (!src || src.length > MAX_MERMAID_CHARS) {
    return { kind: "raw", source: src || "", reason: "diagram exceeds size limit" };
  }
  const rawLines = src
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("%%"));
  if (!rawLines.length) return { kind: "raw", source: src };
  if (rawLines.some((l) => l.length > MAX_LINE_CHARS)) {
    return { kind: "raw", source: src, reason: "line exceeds parser limit" };
  }

  const head = rawLines[0]!;

  // 1. Sequence diagram
  if (/^sequenceDiagram\b/i.test(head)) {
    const actorOrder: string[] = [];
    const actorLabels = new Map<string, string>();
    const rawMsgs: { from: string; to: string; label: string; dashed: boolean }[] = [];
    const ensureActor = (id: string, label?: string) => {
      if (!actorLabels.has(id)) {
        actorOrder.push(id);
        actorLabels.set(id, label || id);
      } else if (label) {
        actorLabels.set(id, label);
      }
    };
    for (const line of rawLines.slice(1)) {
      if (/^(?:autonumber|note\b|loop\b|alt\b|else\b|opt\b|end\b|activate\b|deactivate\b)/i.test(line)) {
        return { kind: "raw", source: src, reason: "advanced sequence construct" };
      }
      const part = /^(?:participant|actor)\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$/i.exec(line);
      if (part) {
        ensureActor(part[1]!, part[2]?.trim());
        continue;
      }
      const msg = /^([A-Za-z0-9_-]+)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
      if (msg) {
        ensureActor(msg[1]!);
        ensureActor(msg[3]!);
        rawMsgs.push({
          from: msg[1]!,
          to: msg[3]!,
          dashed: msg[2]!.startsWith("--"),
          label: msg[4]!.trim(),
        });
        continue;
      }
      return { kind: "raw", source: src, reason: "unsupported sequence line" };
    }
    if (!actorOrder.length) return { kind: "raw", source: src };
    const colW = 165;
    const padX = 90;
    const actors: SeqActor[] = actorOrder.map((id, idx) => ({
      id,
      label: actorLabels.get(id) ?? id,
      x: padX + idx * colW,
    }));
    const xById = new Map(actors.map((a) => [a.id, a.x]));
    const messages: SeqMsg[] = rawMsgs.map((m, idx) => ({
      fromX: xById.get(m.from) ?? padX,
      toX: xById.get(m.to) ?? padX,
      y: 78 + idx * 46,
      label: m.label,
      dashed: m.dashed,
    }));
    return {
      kind: "sequence",
      width: Math.max(420, padX * 2 + Math.max(0, actors.length - 1) * colW),
      height: Math.max(180, 115 + messages.length * 46),
      actors,
      messages,
    };
  }

  // 2. Flowchart / Graph / State diagram
  const flowHead = /^(?:flowchart|graph)\s+(LR|RL|TD|TB|BT)\b/i.exec(head);
  const stateHead = /^stateDiagram(?:-v2)?\b/i.test(head);
  if (!flowHead && !stateHead) return { kind: "raw", source: src };

  const rawDir = flowHead ? flowHead[1]!.toUpperCase() : "TD";
  const dir: "LR" | "TD" = rawDir === "LR" || rawDir === "RL" ? "LR" : "TD";
  const reverseRank = rawDir === "RL" || rawDir === "BT";
  const nodeMap = new Map<string, { id: string; label: string; shape: FlowNode["shape"] }>();
  const rawEdges: { from: string; to: string; label: string; dashed: boolean }[] = [];

  const register = (rawTok: string): string | null => {
    const parsed = parseNodeToken(rawTok);
    if (!parsed) return null;
    const existing = nodeMap.get(parsed.id);
    if (!existing || (existing.label === existing.id && parsed.label !== parsed.id)) {
      nodeMap.set(parsed.id, parsed);
    }
    return parsed.id;
  };

  for (const line of rawLines.slice(1)) {
    // L15: Match directives ONLY when followed by whitespace or EOL so node IDs like `end-node` or `class-a` never vanish!
    if (/^(?:subgraph|end|classDef|class|style|linkStyle|direction)(?:\s|$)/i.test(line)) continue;
    const chain = parseFlowChain(line);
    if (!chain) {
      return { kind: "raw", source: src, reason: "unsupported flowchart statement" };
    }
    const ids: string[] = [];
    for (const tok of chain.nodes) {
      const id = register(tok);
      if (!id) {
        return { kind: "raw", source: src, reason: "unsupported node syntax" };
      }
      ids.push(id);
    }
    for (let k = 0; k < chain.edges.length; k++) {
      const e = chain.edges[k]!;
      rawEdges.push({ from: ids[k]!, to: ids[k + 1]!, label: e.label, dashed: e.dashed });
    }
  }

  if (nodeMap.size === 0) return { kind: "raw", source: src };

  const ids = [...nodeMap.keys()];
  const rank = new Map<string, number>(ids.map((id) => [id, 0]));
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const e of rawEdges) {
      const nextR = (rank.get(e.from) ?? 0) + 1;
      if (nextR > (rank.get(e.to) ?? 0) && nextR < ids.length + 2) {
        rank.set(e.to, nextR);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const byRank = new Map<number, string[]>();
  for (const id of ids) {
    const r = rank.get(id) ?? 0;
    const arr = byRank.get(r) ?? [];
    arr.push(id);
    byRank.set(r, arr);
  }

  const nodeW = 152;
  const nodeH = 44;
  const gapX = dir === "LR" ? 64 : 36;
  const gapY = dir === "LR" ? 28 : 54;
  const pad = 28;

  const nodes: FlowNode[] = [];
  const placed = new Map<string, FlowNode>();
  const ranks = [...byRank.keys()].sort((a, b) => a - b);
  const maxRank = ranks.length ? ranks[ranks.length - 1]! : 0;
  let maxX = 0;
  let maxY = 0;

  for (const r of ranks) {
    const visualR = reverseRank ? maxRank - r : r;
    const list = byRank.get(r)!;
    list.forEach((id, lane) => {
      const info = nodeMap.get(id)!;
      const x = dir === "LR" ? pad + visualR * (nodeW + gapX) : pad + lane * (nodeW + gapX);
      const y = dir === "LR" ? pad + lane * (nodeH + gapY) : pad + visualR * (nodeH + gapY);
      const node: FlowNode = { ...info, rank: r, lane, x, y, w: nodeW, h: nodeH };
      nodes.push(node);
      placed.set(id, node);
      maxX = Math.max(maxX, x + nodeW);
      maxY = Math.max(maxY, y + nodeH);
    });
  }

  const edges: FlowEdge[] = rawEdges
    .map((e) => {
      const a = placed.get(e.from);
      const b = placed.get(e.to);
      if (!a || !b) return null;
      let sx: number;
      let sy: number;
      let ex: number;
      let ey: number;
      if (dir === "LR") {
        const rightToLeft = b.x < a.x;
        sx = rightToLeft ? a.x : a.x + a.w;
        sy = a.y + a.h / 2;
        ex = rightToLeft ? b.x + b.w : b.x;
        ey = b.y + b.h / 2;
      } else {
        const bottomToTop = b.y < a.y;
        sx = a.x + a.w / 2;
        sy = bottomToTop ? a.y : a.y + a.h;
        ex = b.x + b.w / 2;
        ey = bottomToTop ? b.y + b.h : b.y;
      }
      const mx = (sx + ex) / 2;
      const my = (sy + ey) / 2;
      const path =
        dir === "LR"
          ? `M ${sx} ${sy} C ${mx} ${sy}, ${mx} ${ey}, ${ex} ${ey}`
          : `M ${sx} ${sy} C ${sx} ${my}, ${ex} ${my}, ${ex} ${ey}`;
      return { from: e.from, to: e.to, label: e.label, dashed: e.dashed, path, lx: mx, ly: my - 6 };
    })
    .filter((x): x is FlowEdge => Boolean(x));

  return {
    kind: "flow",
    dir,
    width: Math.max(360, maxX + pad),
    height: Math.max(140, maxY + pad),
    nodes,
    edges,
  };
}

@Component({
  selector: "conclave-mermaid",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <div class="chart-card">
      <div class="chart-head">
        <div style="display: flex; align-items: center; gap: 7px; flex-wrap: wrap">
          <conclave-icon name="compare" color="var(--brand-accent)" [size]="15" />
          <b class="chart-title">{{ title() || "Mermaid Diagram" }}</b>
          <span class="chart-kind">mermaid</span>
          @if (parsed().kind === "raw") {
            <span class="lbl">Source view</span>
          }
        </div>
        <div class="chart-actions">
          @if (parsed().kind !== "raw") {
            <button class="btn small" type="button" (click)="showSource.set(!showSource())">
              <conclave-icon name="code" [size]="13" />{{ showSource() ? "Diagram" : "Source" }}
            </button>
            @if (!showSource()) {
              <button class="btn small" type="button" (click)="downloadSvg()">SVG</button>
            }
          }
          <button class="btn small" type="button" (click)="copy()">{{ copied() ? "Copied ✓" : "Copy" }}</button>
        </div>
      </div>

      @if (showSource() || parsed().kind === "raw") {
        <pre class="md-code-block" style="margin: 8px 0 0; padding: 12px; font-family: var(--font-mono); font-size: 12px; overflow: auto"><code>{{ code() }}</code></pre>
      } @else {
        @let p = parsed();
        <div style="overflow-x: auto; padding-top: 6px">
          @if (p.kind === "flow") {
            <svg #svgEl [attr.viewBox]="'0 0 ' + p.width + ' ' + p.height" class="chart-svg"
              [style.min-width.px]="Math.min(p.width, 520)" role="img" [attr.aria-label]="title() || 'Flowchart'">
              <defs>
                <marker id="conclave-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--muted-text)" />
                </marker>
              </defs>
              @for (e of p.edges; track $index) {
                <path [attr.d]="e.path" fill="none" stroke="var(--muted-text)" stroke-width="1.6"
                  [attr.stroke-dasharray]="e.dashed ? '4 4' : null" marker-end="url(#conclave-arrow)" />
                @if (e.label) {
                  <text [attr.x]="e.lx" [attr.y]="e.ly" text-anchor="middle" class="chart-axis-txt">{{ e.label }}</text>
                }
              }
              @for (n of p.nodes; track n.id) {
                @if (n.shape === "diamond") {
                  <polygon [attr.points]="diamondPoints(n)" fill="var(--accent-bg)" stroke="var(--accent-line)" stroke-width="1.5" />
                } @else {
                  <rect [attr.x]="n.x" [attr.y]="n.y" [attr.width]="n.w" [attr.height]="n.h"
                    [attr.rx]="n.shape === 'round' || n.shape === 'db' ? 18 : 8"
                    fill="var(--surface-subtle)" stroke="var(--line-strong)" stroke-width="1.4" />
                }
                <text [attr.x]="n.x + n.w / 2" [attr.y]="n.y + n.h / 2 + 4" text-anchor="middle"
                  style="font-size: 11.5px; font-weight: 550; fill: var(--text)">
                  {{ n.label.length > 22 ? n.label.slice(0, 21) + "…" : n.label }}
                </text>
              }
            </svg>
          } @else if (p.kind === "sequence") {
            <svg #svgEl [attr.viewBox]="'0 0 ' + p.width + ' ' + p.height" class="chart-svg"
              role="img" [attr.aria-label]="title() || 'Sequence diagram'">
              <defs>
                <marker id="conclave-seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--brand-accent)" />
                </marker>
              </defs>
              @for (a of p.actors; track a.id) {
                <line [attr.x1]="a.x" [attr.x2]="a.x" y1="44" [attr.y2]="p.height - 16"
                  stroke="var(--line-strong)" stroke-dasharray="4 4" />
                <rect [attr.x]="a.x - 58" y="12" width="116" height="32" rx="8"
                  fill="var(--surface-subtle)" stroke="var(--line-strong)" stroke-width="1.4" />
                <text [attr.x]="a.x" y="32" text-anchor="middle" style="font-size: 12px; font-weight: 600; fill: var(--text)">
                  {{ a.label.slice(0, 16) }}
                </text>
              }
              @for (m of p.messages; track $index) {
                <line [attr.x1]="m.fromX" [attr.x2]="m.toX" [attr.y1]="m.y" [attr.y2]="m.y"
                  stroke="var(--brand-accent)" stroke-width="1.6"
                  [attr.stroke-dasharray]="m.dashed ? '5 4' : null" marker-end="url(#conclave-seq-arrow)" />
                <text [attr.x]="(m.fromX + m.toX) / 2" [attr.y]="m.y - 6" text-anchor="middle" class="chart-axis-txt">
                  {{ m.label }}
                </text>
              }
            </svg>
          }
        </div>
      }
    </div>
  `,
})
export class MermaidDiagramComponent {
  readonly code = input.required<string>();
  readonly title = input<string | undefined>(undefined);

  protected readonly Math = Math;
  protected readonly showSource = signal(false);
  protected readonly copied = signal(false);
  private readonly svgEl = viewChild<ElementRef<SVGSVGElement>>("svgEl");

  protected readonly parsed = computed(() => parseMermaid(this.code()));

  protected diamondPoints(n: FlowNode): string {
    const cx = n.x + n.w / 2;
    const cy = n.y + n.h / 2;
    return `${cx},${n.y - 4} ${n.x + n.w + 4},${cy} ${cx},${n.y + n.h + 4} ${n.x - 4},${cy}`;
  }

  protected copy() {
    void navigator.clipboard?.writeText(this.code()).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1500);
    });
  }

  protected downloadSvg() {
    const svg = this.svgEl()?.nativeElement;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const blob = new Blob([clone.outerHTML], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: "diagram.svg" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
