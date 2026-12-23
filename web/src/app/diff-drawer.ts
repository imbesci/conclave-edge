import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from "@angular/core";

import { api, type DiffResult, type SourceCitation } from "./api";
import { HlmBadgeDirective, HlmButtonDirective } from "./hlm";
import { dateTime, IconComponent, sourceLabel } from "./ui";

export type DiffRequest =
  | { kind: "files"; spaceId: string; leftId: string; rightId: string }
  | { kind: "artifacts"; spaceId: string; leftId: string; rightId: string }
  | { kind: "playbook_runs"; playbookId: string; leftRunId: string; rightRunId: string };

export type DiffFileJump = {
  artifactId: string;
  page?: number | null;
};

const RISK_METRIC_RE = /\b(leverage|debt|spread|default|loss|risk|exposure|drawdown|ratio)\b|\(x\)/i;

@Component({
  selector: "conclave-diff-drawer",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmBadgeDirective, HlmButtonDirective, IconComponent],
  host: {
    style: "display: contents",
    "(window:keydown.escape)": "onEscape($event)",
  },
  template: `
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Side-by-side diff viewer" (click)="closed.emit()">
      <div #modalEl class="diff-modal" tabindex="-1" (click)="$event.stopPropagation()">
        <header class="diff-head">
          <div style="display: flex; align-items: center; gap: 10px; min-width: 0">
            <conclave-icon name="compare" color="var(--brand-accent)" [size]="18" />
            <div style="min-width: 0">
              <h2 style="margin: 0; font-size: 16px; font-weight: 600">
                @if (diff(); as d) {
                  {{ d.kind === "files" ? "Document version comparison" : (d.playbook_name || "Playbook run comparison") }}
                } @else {
                  Comparison
                }
              </h2>
              @if (diff(); as d) {
                <div class="lbl" style="margin-top: 2px">
                  @if (d.kind === "files") {
                    {{ d.left["name"] }} → {{ d.right["name"] }}
                  } @else {
                    {{ whenDate(d.left["completed_at"]) }} → {{ whenDate(d.right["completed_at"]) }}
                  }
                </div>
              }
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 6px; flex: none">
            <button hlmBtn [variant]="layout() === 'split' ? 'default' : 'outline'" size="sm" type="button"
              (click)="layout.set('split')">Side-by-side</button>
            <button hlmBtn [variant]="layout() === 'unified' ? 'default' : 'outline'" size="sm" type="button"
              (click)="layout.set('unified')">Unified</button>
            <button hlmBtn variant="ghost" size="sm" type="button" aria-label="Close diff" (click)="closed.emit()">×</button>
          </div>
        </header>

        <div class="diff-body">
          @if (loading()) {
            <div class="lbl" style="padding: 20px 0">Computing diff &amp; numeric deltas…</div>
          } @else if (error()) {
            <div class="alert-box" role="alert">{{ error() }}</div>
          } @else if (diff(); as d) {
            <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center">
              @if (d.no_text) {
                <span hlmBadge variant="warning">No extractable text</span>
              } @else if (d.identical && !d.truncated) {
                <span hlmBadge variant="success">Identical text</span>
              } @else {
                <span hlmBadge variant="success">+{{ d.stats.added }} added</span>
                <span hlmBadge variant="destructive">−{{ d.stats.removed }} removed</span>
                <span hlmBadge variant="accent">~{{ d.stats.changed }} modified</span>
                @if (d.truncated) {
                  <span hlmBadge variant="warning">Partial preview</span>
                }
              }
              @if (d.kind === "files") {
                <button class="link-btn" type="button" (click)="openFile.emit({ artifactId: d.left['artifact_id'] })">
                  Open {{ d.left["name"] }}
                </button>
                <span class="lbl">·</span>
                <button class="link-btn" type="button" (click)="openFile.emit({ artifactId: d.right['artifact_id'] })">
                  Open {{ d.right["name"] }}
                </button>
              }
            </div>

            @if (d.no_text) {
              <div class="alert-box" role="note" style="background: var(--warn-bg); border-color: var(--warn-line); color: var(--warn-ink)">
                One or both documents have no extracted text (for example, image-only scanned PDFs). They cannot be confirmed identical by text comparison.
              </div>
            } @else if (d.truncated) {
              <div class="alert-box" role="note" style="background: var(--warn-bg); border-color: var(--warn-line); color: var(--warn-ink)">
                Large document diff truncated to the first preview window
                @if (d.hunks_truncated) { (showing first 120 of {{ d.stats.total_hunks }} hunks) }.
                Full-text hashes were compared{{ d.identical ? " and match" : " and differ" }}.
              </div>
            }

            @if (d.metric_diff?.numeric_deltas?.length) {
              <section class="card" style="padding: 12px 14px">
                <div style="font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted-text); margin-bottom: 8px">
                  Numeric metric deltas
                </div>
                <div class="md-table-wrap" style="margin: 0">
                  <table class="md-table">
                    <thead>
                      <tr>
                        <th>Metric</th>
                        <th class="num">Before</th>
                        <th class="num">After</th>
                        <th class="num">Δ</th>
                        <th class="num">% Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (nd of d.metric_diff.numeric_deltas!; track nd.metric) {
                        <tr>
                          <td style="font-weight: 500; text-transform: capitalize">{{ nd.metric }}</td>
                          <td class="num">{{ fmtNum(nd.before) }}</td>
                          <td class="num">{{ fmtNum(nd.after) }}</td>
                          <td class="num" [style.color]="deltaColor(nd.metric, nd.delta)">
                            {{ nd.delta > 0 ? "+" : "" }}{{ fmtNum(nd.delta) }}
                          </td>
                          <td class="num" [style.color]="deltaColor(nd.metric, nd.delta)">
                            @if (nd.pct_change === null || nd.pct_change === undefined) {
                              new
                            } @else {
                              {{ nd.delta > 0 ? "+" : "−" }}{{ Math.abs(nd.pct_change).toFixed(1) }}%
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </section>
            }

            @if (d.metric_diff?.added_items?.length || d.metric_diff?.removed_items?.length) {
              <section class="card" style="padding: 12px 14px; display: flex; flex-direction: column; gap: 8px">
                <div style="font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted-text)">
                  Key finding changes
                </div>
                @if (d.metric_diff.added_items?.length) {
                  <div class="chips">
                    @for (item of d.metric_diff.added_items!.slice(0, 8); track item) {
                      <span hlmBadge variant="success">+ {{ item }}</span>
                    }
                  </div>
                }
                @if (d.metric_diff.removed_items?.length) {
                  <div class="chips">
                    @for (item of d.metric_diff.removed_items!.slice(0, 8); track item) {
                      <span hlmBadge variant="destructive">− {{ item }}</span>
                    }
                  </div>
                }
              </section>
            }

            @if (d.kind === "playbook_runs" && ((d.left["sources"]?.length ?? 0) > 0 || (d.right["sources"]?.length ?? 0) > 0)) {
              <section class="card" style="padding: 12px 14px; display: flex; flex-direction: column; gap: 8px">
                <div style="font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted-text)">
                  Click-to-Verify cited sources
                </div>
                <div class="chips">
                  @for (src of d.right["sources"] ?? []; track src.server + ':' + src.object_ref) {
                    <button class="chip" type="button" (click)="inspectCitation.emit({ source: src, messageId: d.right['message_id'], taskId: d.right['task_id'] })">
                      {{ fmtSource(src) }}
                    </button>
                  }
                  @for (src of d.left["sources"] ?? []; track src.server + ':' + src.object_ref) {
                    <button class="chip" type="button" style="opacity: 0.78" (click)="inspectCitation.emit({ source: src, messageId: d.left['message_id'], taskId: d.left['task_id'] })">
                      Prior: {{ fmtSource(src) }}
                    </button>
                  }
                </div>
              </section>
            }

            @if (d.hunks.length) {
              @for (hk of d.hunks; track $index) {
                <section class="diff-hunk">
                  <div class="diff-hunk-bar">
                    <span class="mono" style="font-size: 11.5px">
                      @@ L{{ hk.left_start }} → R{{ hk.right_start }} @@
                    </span>
                    <div style="display: flex; gap: 8px; align-items: center">
                      @if (d.kind === "files" && hk.left_page) {
                        <button class="link-btn" type="button" style="font-size: 11.5px"
                          (click)="openFile.emit({ artifactId: d.left['artifact_id'], page: hk.left_page })">
                          Left p.{{ hk.left_page }}
                        </button>
                      }
                      @if (d.kind === "files" && hk.right_page) {
                        <button class="link-btn" type="button" style="font-size: 11.5px"
                          (click)="openFile.emit({ artifactId: d.right['artifact_id'], page: hk.right_page })">
                          Right p.{{ hk.right_page }}
                        </button>
                      }
                    </div>
                  </div>
                  @if (layout() === "split") {
                    <div class="diff-split">
                      @for (r of hk.rows; track $index) {
                        <div class="diff-cell" [class.diff-del]="r.kind === 'delete' || r.kind === 'replace'">
                          <span class="diff-ln">{{ r.left_line ?? "" }}</span>
                          <span class="diff-txt">{{ r.left_text }}</span>
                        </div>
                        <div class="diff-cell" [class.diff-add]="r.kind === 'insert' || r.kind === 'replace'">
                          <span class="diff-ln">{{ r.right_line ?? "" }}</span>
                          <span class="diff-txt">{{ r.right_text }}</span>
                        </div>
                      }
                    </div>
                  } @else {
                    <div class="diff-unified">
                      @for (r of hk.rows; track $index) {
                        @if (r.kind === "equal") {
                          <div class="diff-cell">
                            <span class="diff-ln">{{ r.left_line }}</span>
                            <span class="diff-ln">{{ r.right_line }}</span>
                            <span class="diff-txt">  {{ r.left_text }}</span>
                          </div>
                        } @else {
                          @if (r.left_line !== null) {
                            <div class="diff-cell diff-del">
                              <span class="diff-ln">{{ r.left_line }}</span>
                              <span class="diff-ln"></span>
                              <span class="diff-txt">− {{ r.left_text }}</span>
                            </div>
                          }
                          @if (r.right_line !== null) {
                            <div class="diff-cell diff-add">
                              <span class="diff-ln"></span>
                              <span class="diff-ln">{{ r.right_line }}</span>
                              <span class="diff-txt">+ {{ r.right_text }}</span>
                            </div>
                          }
                        }
                      }
                    </div>
                  }
                </section>
              }
            } @else if (!d.identical && !d.no_text) {
              <div class="empty">
                {{ d.truncated ? "Differences occur beyond the displayed preview window." : "No line-level text differences detected." }}
              </div>
            }
          }
        </div>
      </div>
    </div>
  `,
})
export class DiffDrawerComponent implements AfterViewInit, OnDestroy {
  readonly request = input.required<DiffRequest>();
  readonly closed = output<void>();
  readonly openFile = output<DiffFileJump>();
  readonly inspectCitation = output<{
    source: SourceCitation;
    messageId?: string | null;
    taskId?: string | null;
  }>();

  protected readonly Math = Math;
  protected readonly layout = signal<"split" | "unified">(
    typeof window !== "undefined" && window.innerWidth <= 740 ? "unified" : "split",
  );
  protected readonly loading = signal(true);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly diff = signal<DiffResult | undefined>(undefined);
  protected readonly whenDate = dateTime;
  protected readonly fmtSource = sourceLabel;

  private readonly modalEl = viewChild<ElementRef<HTMLElement>>("modalEl");
  private readonly prevFocus =
    typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;

  constructor() {
    effect((onCleanup) => {
      const req = this.request();
      let cancelled = false;
      this.loading.set(true);
      this.error.set(undefined);
      this.diff.set(undefined);
      const p =
        req.kind === "files"
          ? api.diffFiles(req.spaceId, req.leftId, req.rightId)
          : req.kind === "artifacts"
            ? api.diffArtifacts(req.spaceId, req.leftId, req.rightId)
            : api.diffPlaybookRuns(req.playbookId, req.leftRunId, req.rightRunId);
      void p
        .then((res) => {
          if (!cancelled) this.diff.set(res);
        })
        .catch((err) => {
          if (!cancelled) this.error.set((err as Error).message || "Could not load diff.");
        })
        .finally(() => {
          if (!cancelled) this.loading.set(false);
        });
      onCleanup(() => {
        cancelled = true;
      });
    });
  }

  ngAfterViewInit(): void {
    setTimeout(() => this.modalEl()?.nativeElement.focus());
  }

  ngOnDestroy(): void {
    this.prevFocus?.focus?.();
  }

  protected onEscape(e: Event) {
    e.preventDefault();
    e.stopPropagation();
    this.closed.emit();
  }

  protected deltaColor(metric: string, delta: number): string {
    if (RISK_METRIC_RE.test(metric)) {
      return delta > 0 ? "var(--warn-ink)" : "var(--ok-ink)";
    }
    return delta > 0 ? "var(--ok-ink)" : "var(--alert-ink)";
  }

  protected fmtNum(v: number): string {
    if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B`;
    if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
    if (Math.abs(v) >= 1_000) return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  }
}
