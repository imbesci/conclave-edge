import { ChangeDetectionStrategy, Component, computed, input, signal } from "@angular/core";

import type { ChartSpec } from "./api";
import { parseChartSpec } from "./chart-spec";
import { InlineChartComponent } from "./inline-chart";
import { MermaidDiagramComponent } from "./mermaid-diagram";

type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "code"; text: string }
  | { kind: "link"; text: string; href: string };

type MdBlock =
  | { kind: "heading"; level: number; tokens: InlineToken[] }
  | { kind: "paragraph"; tokens: InlineToken[] }
  | { kind: "code"; lang: string; code: string }
  | { kind: "chart"; spec: ChartSpec }
  | { kind: "mermaid"; code: string }
  | { kind: "table"; headers: InlineToken[][]; aligns: ("left" | "right")[]; rows: InlineToken[][][] }
  | { kind: "ul"; items: InlineToken[][] }
  | { kind: "ol"; items: InlineToken[][] }
  | { kind: "quote"; tokens: InlineToken[] }
  | { kind: "hr" };

const NUMERIC_RE = /^\s*[-+$€£(]?[\d,]+(?:\.\d+)?[%xMbBkK)]*\s*$/;

function parseInline(src: string): InlineToken[] {
  const out: InlineToken[] = [];
  const re = /(`[^`\n]+`|\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  for (const m of src.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ kind: "text", text: src.slice(last, idx) });
    const full = m[0];
    if (full.startsWith("`")) {
      out.push({ kind: "code", text: full.slice(1, -1) });
    } else if (full.startsWith("**")) {
      out.push({ kind: "bold", text: full.slice(2, -2) });
    } else if (full.startsWith("*")) {
      out.push({ kind: "italic", text: full.slice(1, -1) });
    } else if (m[2] && m[3]) {
      out.push({ kind: "link", text: m[2], href: m[3] });
    } else {
      out.push({ kind: "text", text: full });
    }
    last = idx + full.length;
  }
  if (last < src.length) out.push({ kind: "text", text: src.slice(last) });
  return out.length ? out : [{ kind: "text", text: src }];
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isTableSep(line: string): boolean {
  const t = line.trim();
  if (!t.includes("|")) return false;
  const cells = splitTableRow(t);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function parseMarkdown(raw: string): MdBlock[] {
  const lines = (raw || "").replace(/\r\n/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block: accept 3+ backticks with optional spaces/info string (H1).
    const fence = /^(`{3,})\s*([^\s`]*)?.*$/.exec(line.trim());
    if (fence) {
      const fenceLen = fence[1]!.length;
      const lang = fence[2] || "";
      const closeRe = new RegExp(`^\`{${fenceLen},}\\s*$`);
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !closeRe.test(lines[i]!.trim())) {
        codeLines.push(lines[i]!);
        i++;
      }
      const closed = i < lines.length;
      if (closed) i++;
      const code = codeLines.join("\n");
      const lowLang = lang.toLowerCase();
      if (closed && (lowLang === "chart" || lowLang === "conclave-chart")) {
        const parsed = parseChartSpec(code);
        if (parsed) {
          blocks.push({ kind: "chart", spec: parsed });
          continue;
        }
      }
      if (closed && lowLang === "mermaid" && code.trim()) {
        blocks.push({ kind: "mermaid", code });
        continue;
      }
      blocks.push({ kind: "code", lang, code });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push({ kind: "hr" });
      i++;
      continue;
    }

    // Heading
    const h = /^(#{1,4})\s+(.+)$/.exec(line.trim());
    if (h) {
      blocks.push({ kind: "heading", level: h[1]!.length, tokens: parseInline(h[2]!.trim()) });
      i++;
      continue;
    }

    // GFM Table
    if (line.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1]!)) {
      const rawHeaders = splitTableRow(line);
      const sepCells = splitTableRow(lines[i + 1]!);
      i += 2;
      const rawRows: string[][] = [];
      while (i < lines.length && lines[i]!.includes("|") && lines[i]!.trim() !== "") {
        const cells = splitTableRow(lines[i]!);
        while (cells.length < rawHeaders.length) cells.push("");
        rawRows.push(cells.slice(0, rawHeaders.length));
        i++;
      }
      const aligns: ("left" | "right")[] = rawHeaders.map((_, col) => {
        const sep = sepCells[col] || "";
        if (sep.endsWith(":") && !sep.startsWith(":")) return "right";
        const nonEmpty = rawRows.map((r) => r[col] || "").filter(Boolean);
        return nonEmpty.length > 0 && nonEmpty.every((v) => NUMERIC_RE.test(v)) ? "right" : "left";
      });
      blocks.push({
        kind: "table",
        headers: rawHeaders.map(parseInline),
        aligns,
        rows: rawRows.map((r) => r.map(parseInline)),
      });
      continue;
    }

    // Blockquote
    if (line.trim().startsWith("> ")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        qLines.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ kind: "quote", tokens: parseInline(qLines.join(" ")) });
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: InlineToken[][] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i]!)) {
        items.push(parseInline(lines[i]!.replace(/^\s*[-*•]\s+/, "").trim()));
        i++;
      }
      blocks.push({ kind: "ul", items });
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: InlineToken[][] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        items.push(parseInline(lines[i]!.replace(/^\s*\d+\.\s+/, "").trim()));
        i++;
      }
      blocks.push({ kind: "ol", items });
      continue;
    }

    // Paragraph (coalesce contiguous plain lines)
    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() !== "" &&
      !/^`{3,}/.test(lines[i]!.trim()) &&
      !/^(#{1,4})\s+/.test(lines[i]!.trim()) &&
      !/^\s*[-*•]\s+/.test(lines[i]!) &&
      !/^\s*\d+\.\s+/.test(lines[i]!) &&
      !lines[i]!.trim().startsWith("> ") &&
      !(lines[i]!.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1]!))
    ) {
      pLines.push(lines[i]!);
      i++;
    }
    // Guarantee forward progress on any unrecognized line so parseMarkdown can never infinite-loop (H1).
    if (pLines.length === 0) {
      pLines.push(lines[i]!);
      i++;
    }
    blocks.push({ kind: "paragraph", tokens: parseInline(pLines.join("\n")) });
  }
  return blocks;
}

@Component({
  selector: "conclave-inline",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (tok of tokens(); track $index) {
      @switch (tok.kind) {
        @case ("bold") { <strong>{{ tok.text }}</strong> }
        @case ("italic") { <em>{{ tok.text }}</em> }
        @case ("code") { <code class="md-inline-code">{{ tok.text }}</code> }
        @case ("link") {
          <a [href]="tok.href" target="_blank" rel="noopener noreferrer">{{ tok.text }}</a>
        }
        @default { {{ tok.text }} }
      }
    }
  `,
})
export class InlineMarkdownComponent {
  readonly tokens = input.required<InlineToken[]>();
}

@Component({
  selector: "conclave-markdown",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [InlineChartComponent, InlineMarkdownComponent, MermaidDiagramComponent],
  template: `
    <div class="md-root" [class.md-streaming]="streaming()">
      @for (b of blocks(); track $index) {
        @switch (b.kind) {
          @case ("heading") {
            @if (b.level === 1) { <h2 class="md-h1"><conclave-inline [tokens]="b.tokens" /></h2> }
            @else if (b.level === 2) { <h3 class="md-h2"><conclave-inline [tokens]="b.tokens" /></h3> }
            @else { <h4 class="md-h3"><conclave-inline [tokens]="b.tokens" /></h4> }
          }
          @case ("paragraph") {
            <p class="md-p"><conclave-inline [tokens]="b.tokens" /></p>
          }
          @case ("quote") {
            <blockquote class="md-quote"><conclave-inline [tokens]="b.tokens" /></blockquote>
          }
          @case ("hr") {
            <hr class="md-hr" />
          }
          @case ("ul") {
            <ul class="md-list">
              @for (it of b.items; track $index) {
                <li><conclave-inline [tokens]="it" /></li>
              }
            </ul>
          }
          @case ("ol") {
            <ol class="md-list">
              @for (it of b.items; track $index) {
                <li><conclave-inline [tokens]="it" /></li>
              }
            </ol>
          }
          @case ("table") {
            <div class="md-table-wrap">
              <table class="md-table">
                <thead>
                  <tr>
                    @for (h of b.headers; track $index) {
                      <th [class.num]="b.aligns[$index] === 'right'"><conclave-inline [tokens]="h" /></th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (row of b.rows; track $index) {
                    <tr>
                      @for (cell of row; track $index) {
                        <td [class.num]="b.aligns[$index] === 'right'"><conclave-inline [tokens]="cell" /></td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          @case ("chart") {
            <div style="margin: 10px 0">
              @defer (on immediate) {
                <conclave-chart [spec]="b.spec" [compact]="true" />
              } @loading (after 60ms; minimum 120ms) {
                <div class="skel-card" aria-hidden="true"><span class="skel" style="height: 140px; width: 100%"></span></div>
              } @error {
                <div class="alert-box">Couldn't load interactive chart module. Reload the page to retry.</div>
              }
            </div>
          }
          @case ("mermaid") {
            <div style="margin: 10px 0">
              @defer (on immediate) {
                <conclave-mermaid [code]="b.code" />
              } @loading (after 60ms; minimum 120ms) {
                <div class="skel-card" aria-hidden="true"><span class="skel" style="height: 120px; width: 100%"></span></div>
              } @error {
                <pre class="md-code-block"><code>{{ b.code }}</code></pre>
              }
            </div>
          }
          @case ("code") {
            <div class="md-code-block">
              <div class="md-code-head">
                <span class="mono" style="font-size: 11px">{{ b.lang || "code" }}</span>
                <button class="link-btn" type="button" style="font-size: 11px" (click)="copyCode(b.code, $index)">
                  {{ copiedIdx() === $index ? "Copied ✓" : "Copy" }}
                </button>
              </div>
              <pre><code>{{ b.code }}</code></pre>
            </div>
          }
        }
      }
      @if (streaming()) {
        <span class="stream-caret" aria-hidden="true"></span>
      }
    </div>
  `,
})
export class MarkdownComponent {
  readonly content = input.required<string>();
  readonly streaming = input(false);
  protected readonly blocks = computed(() => parseMarkdown(this.content()));
  protected readonly copiedIdx = signal<number | null>(null);

  protected copyCode(code: string, idx: number) {
    void navigator.clipboard?.writeText(code).then(() => {
      this.copiedIdx.set(idx);
      setTimeout(() => {
        if (this.copiedIdx() === idx) this.copiedIdx.set(null);
      }, 1500);
    });
  }
}
