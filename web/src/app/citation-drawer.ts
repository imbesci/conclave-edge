import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from "@angular/core";

import { api, type CitationEvidence, type SourceCitation } from "./api";
import { dateTime, IconComponent, sourceLabel } from "./ui";

export type CitationTarget = {
  source: SourceCitation;
  allSources?: SourceCitation[];
  label?: string;
  artifactId?: string;
  messageId?: string | null;
  taskId?: string | null;
};

type HighlightSeg = { text: string; hit: boolean };

function highlightSegments(text: string, query?: string): HighlightSeg[] {
  const raw = text || "";
  if (!query || !query.trim()) return [{ text: raw, hit: false }];
  const terms = [
    ...new Set(
      query
        .split(/[^A-Za-z0-9_-]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3),
    ),
  ].slice(0, 8);
  if (!terms.length) return [{ text: raw, hit: false }];
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  const out: HighlightSeg[] = [];
  let last = 0;
  for (const m of raw.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push({ text: raw.slice(last, idx), hit: false });
    out.push({ text: m[0], hit: true });
    last = idx + m[0].length;
  }
  if (last < raw.length) out.push({ text: raw.slice(last), hit: false });
  return out.length ? out : [{ text: raw, hit: false }];
}

@Component({
  selector: "conclave-citation-drawer",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <aside class="drawer wide" role="dialog" aria-label="Click-to-verify citation">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px">
        <h2 style="margin: 0; font-size: 16px; font-weight: 600; display: flex; align-items: center; gap: 8px">
          <conclave-icon name="shield" color="var(--ok)" />Verify source citation
        </h2>
        <button class="btn small" type="button" aria-label="Close" (click)="closed.emit()">×</button>
      </div>

      <div class="lbl" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap">
        <span>{{ target().label || formatSource(activeSource()) }}</span>
        @if (target().artifactId) {
          <button class="link-btn" type="button" style="font-size: 12px"
            (click)="openArtifact.emit(target().artifactId!)">
            Open file →
          </button>
        }
      </div>

      @if (allSources().length > 1) {
        <div class="chips" role="tablist" aria-label="Cited sections" style="gap: 5px">
          @for (s of allSources(); track s.object_ref; let idx = $index) {
            <button class="chip" type="button" role="tab"
              [style.border-color]="selectedIdx() === idx ? 'var(--brand-accent)' : null"
              [style.background]="selectedIdx() === idx ? 'var(--accent-bg)' : null"
              [attr.aria-selected]="selectedIdx() === idx"
              (click)="selectedIdx.set(idx)">
              Section {{ sectionNum(s, idx) }}
            </button>
          }
        </div>
      }

      @if (error()) {
        <div class="alert-box" role="alert">
          <b>Source unavailable</b>
          <div style="margin-top: 4px">{{ error() }}</div>
        </div>
      } @else if (citation(); as c) {
        <div class="safe-note" style="margin: 0; display: flex; align-items: center; gap: 8px">
          <conclave-icon name="check" color="var(--ok)" [size]="15" />
          <span>
            Verified live against your current entitlements · <b>{{ c.space_name }}</b> (epoch {{ c.epoch }})
          </span>
        </div>

        <div class="card" style="padding: 14px; display: flex; flex-direction: column; gap: 10px">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <span class="pill done">{{ kindBadge(c.kind) }}</span>
              <span class="mono" style="font-size: 12px">{{ c.server }}:{{ c.object_ref }}</span>
            </div>
            <div style="font-size: 16px; font-weight: 600; margin-top: 6px">{{ c.title }}</div>
            <div class="lbl" style="margin-top: 2px">Read at {{ whenDate(c.read_at) }}</div>
          </div>

          @if (c.kind === "passage" || c.kind === "crm_note") {
            @if (c.evidence["query"]) {
              <div class="lbl">Matched query: <span class="mono">{{ c.evidence["query"] }}</span></div>
            }
            @if (
              c.evidence["heading"] ||
              c.evidence["page"] !== undefined ||
              c.evidence["passage"] !== undefined ||
              c.evidence["score"] !== undefined
            ) {
              <div class="lbl">
                @if (c.evidence["heading"]) {
                  <b>{{ c.evidence["heading"] }}</b>
                  @if (c.evidence["page"] !== undefined || c.evidence["passage"] !== undefined || c.evidence["score"] !== undefined) { · }
                }
                @if (c.evidence["page"] !== undefined) {
                  Page {{ c.evidence["page"] }}
                  @if (c.evidence["passage"] !== undefined || c.evidence["score"] !== undefined) { · }
                }
                @if (c.evidence["passage"] !== undefined) { Passage #{{ c.evidence["passage"] }} }
                @if (c.evidence["score"] !== undefined) { · relevance {{ c.evidence["score"] }} }
              </div>
            }
            @if (c.evidence["client"] || c.evidence["date"]) {
              <div class="lbl">
                @if (c.evidence["client"]) { Client: {{ c.evidence["client"] }} }
                @if (c.evidence["date"]) { · {{ c.evidence["date"] }} }
              </div>
            }
            <div style="padding: 12px; border-radius: 8px; background: var(--bg); font-size: 13.5px; line-height: 1.6; white-space: pre-wrap; max-height: 360px; overflow-y: auto">
              @for (seg of passageParts(); track $index) {
                @if (seg.hit) {
                  <mark style="background: var(--highlight-bg); color: var(--text); padding: 0 2px; border-radius: 3px">{{ seg.text }}</mark>
                } @else {
                  <span>{{ seg.text }}</span>
                }
              }
            </div>
          } @else if (c.kind === "sql_row") {
            @if (c.evidence["query"]) {
              <div class="lbl">Search query: <span class="mono">{{ c.evidence["query"] }}</span></div>
            }
            <table style="width: 100%; border-collapse: collapse; font-size: 13px">
              @for (entry of sqlFields(); track entry.key) {
                <tr style="border-bottom: 1px solid var(--line)">
                  <td class="mono" style="padding: 6px 8px 6px 0; color: var(--muted-text); vertical-align: top; max-width: 42vw; overflow-wrap: anywhere">{{ entry.key }}</td>
                  <td style="padding: 6px 0; font-weight: 500; overflow-wrap: anywhere">{{ entry.value }}</td>
                </tr>
              }
            </table>
          } @else if (c.kind === "sql_aggregate") {
            @if (c.evidence["sql"]) {
              <pre class="email-body" style="margin: 0; font-size: 12px">{{ c.evidence["sql"] }}</pre>
            }
            @for (row of aggRows(); track $index) {
              <div class="person-row">
                <b>{{ row["group"] }}</b>
                <span class="mono">{{ row["total"] }} ({{ row["count"] }} rows)</span>
              </div>
            }
          } @else if (c.kind === "sandbox_cell") {
            @if (sandboxInputs().length) {
              <div>
                <div class="lbl" style="font-weight: 600; margin-bottom: 4px">Sandbox inputs</div>
                <div class="chips">
                  @for (inp of sandboxInputs(); track inp) {
                    <span class="chip" style="cursor: default">{{ inp }}</span>
                  }
                </div>
              </div>
            }
            @if (c.evidence["code"]) {
              <div>
                <div class="lbl" style="font-weight: 600; margin-bottom: 4px">
                  Python cell {{ c.evidence["cell"] || "" }}
                  @if (c.evidence["exit_code"] !== undefined) { · exit {{ c.evidence["exit_code"] }} }
                </div>
                <pre class="email-body" style="margin: 0; font-size: 12px; max-height: 220px">{{ c.evidence["code"] }}</pre>
              </div>
            }
            @if (c.evidence["stdout"]) {
              <div>
                <div class="lbl" style="font-weight: 600; margin-bottom: 4px">Output</div>
                <pre class="email-body" style="margin: 0; font-size: 12px; max-height: 140px">{{ c.evidence["stdout"] }}</pre>
              </div>
            }
            @if (c.evidence["watermark"]) {
              <div class="lbl" style="font-size: 11px">{{ c.evidence["watermark"] }}</div>
            }
          } @else {
            <pre class="email-body" style="margin: 0; font-size: 12px">{{ rawEvidenceJson() }}</pre>
          }

          @if (c.related_artifacts.length) {
            <div style="border-top: 1px solid var(--line); padding-top: 10px">
              <div class="lbl" style="font-weight: 600; margin-bottom: 6px">Deliverables &amp; exported files</div>
              <div class="chips">
                @for (art of c.related_artifacts; track art.artifact_id) {
                  <button class="chip" type="button" (click)="download(art)">↓ {{ art.name }}</button>
                }
              </div>
            </div>
          }
        </div>

        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          @if (target().messageId) {
            <button class="btn small" type="button" (click)="openLineage.emit(target().messageId!)">
              Open full lineage DAG
            </button>
          }
          <button class="btn small" type="button" (click)="closed.emit()">Close</button>
        </div>
      } @else {
        <div class="lbl">Re-checking entitlements and loading source evidence…</div>
      }
    </aside>
  `,
})
export class CitationDrawerComponent {
  readonly target = input.required<CitationTarget>();
  readonly closed = output<void>();
  readonly openLineage = output<string>();
  readonly openArtifact = output<string>();

  protected readonly selectedIdx = signal(0);
  protected readonly allSources = computed<SourceCitation[]>(() => {
    const t = this.target();
    return t.allSources && t.allSources.length > 0 ? t.allSources : [t.source];
  });
  protected readonly activeSource = computed<SourceCitation>(() => {
    const list = this.allSources();
    const idx = Math.max(0, Math.min(this.selectedIdx(), list.length - 1));
    return list[idx] ?? this.target().source;
  });
  protected readonly citation = signal<CitationEvidence | undefined>(undefined);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly formatSource = sourceLabel;
  protected readonly whenDate = dateTime;

  protected sectionNum(src: SourceCitation, idx: number): number {
    if (src.object_ref.includes("#")) {
      const n = Number(src.object_ref.split("#")[1]);
      if (Number.isFinite(n)) return n + 1;
    }
    return idx + 1;
  }

  protected readonly passageParts = computed(() => {
    const c = this.citation();
    if (!c) return [];
    return highlightSegments(
      String(c.evidence["text"] ?? ""),
      typeof c.evidence["query"] === "string" ? c.evidence["query"] : undefined,
    );
  });

  protected readonly sqlFields = computed(() => {
    const fields = this.citation()?.evidence["fields"];
    if (!fields || typeof fields !== "object") return [];
    return Object.entries(fields as Record<string, unknown>).map(([key, value]) => ({
      key,
      value: typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? ""),
    }));
  });

  protected readonly aggRows = computed(() => {
    const rows = this.citation()?.evidence["rows"];
    return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
  });

  protected readonly sandboxInputs = computed(() => {
    const inputs = this.citation()?.evidence["inputs"];
    return Array.isArray(inputs) ? inputs.map((x) => String(x)) : [];
  });

  protected readonly rawEvidenceJson = computed(() =>
    JSON.stringify(this.citation()?.evidence ?? {}, null, 2),
  );

  private reqSeq = 0;

  constructor() {
    effect(() => {
      this.target();
      this.selectedIdx.set(0);
    });
    effect((onCleanup) => {
      const t = this.target();
      const src = this.activeSource();
      const seq = ++this.reqSeq;
      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
      });
      this.citation.set(undefined);
      this.error.set(undefined);
      void api
        .citation({
          server: src.server,
          object_ref: src.object_ref,
          message_id: t.messageId ?? undefined,
          task_id: t.taskId ?? undefined,
        })
        .then((res) => {
          if (!cancelled && seq === this.reqSeq) this.citation.set(res);
        })
        .catch((err) => {
          if (!cancelled && seq === this.reqSeq) {
            this.error.set(
              (err as Error).message ||
                "You do not have current entitlements to inspect this source.",
            );
          }
        });
    });
  }

  protected kindBadge(kind: string): string {
    const map: Record<string, string> = {
      passage: "Highlighted passage",
      sql_row: "SQL warehouse row",
      sql_aggregate: "SQL aggregate",
      crm_note: "Client note",
      sandbox_cell: "Python sandbox cell",
    };
    return map[kind] ?? kind;
  }

  protected download(art: { artifact_id: string; name: string }) {
    void api.download(art).catch(() => undefined);
  }
}
