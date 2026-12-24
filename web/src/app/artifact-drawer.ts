import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from "@angular/core";
import { DomSanitizer, type SafeResourceUrl } from "@angular/platform-browser";

import {
  api,
  type Artifact,
  type ArtifactComment,
  type ArtifactDetail,
} from "./api";
import { HlmBadgeDirective, HlmButtonDirective } from "./hlm";
import { InlineChartComponent, parseChartSpec } from "./inline-chart";
import { MarkdownComponent } from "./markdown";
import { MermaidDiagramComponent } from "./mermaid-diagram";
import { OfficeViewerComponent } from "./office-viewer";
import { SandboxedArtifactFrameComponent } from "./sandboxed-artifact-frame";
import { formatBytes, IconComponent, time } from "./ui";

function parseCsvRows(text: string): { headers: string[]; rows: string[][] } {
  const lines = text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);
  if (!lines.length) return { headers: [], rows: [] };
  const parseLine = (ln: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < ln.length; i++) {
      const ch = ln[i]!;
      if (inQ) {
        if (ch === '"' && ln[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQ = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ",") {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseLine(lines[0]!);
  const rows = lines.slice(1, 251).map((ln) => {
    const r = parseLine(ln);
    while (r.length < headers.length) r.push("");
    return r.slice(0, headers.length);
  });
  return { headers, rows };
}

@Component({
  selector: "conclave-artifact-drawer",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    HlmBadgeDirective,
    HlmButtonDirective,
    IconComponent,
    InlineChartComponent,
    MarkdownComponent,
    MermaidDiagramComponent,
    OfficeViewerComponent,
    SandboxedArtifactFrameComponent,
  ],
  host: {
    style: "display: contents",
    "(window:keydown.escape)": "onEscape($event)",
    "(window:resize)": "onWindowResize()",
  },
  template: `
    <aside #drawerEl class="drawer artifact-drawer"
      [class.artifact-resizing]="resizing()"
      [style.--art-drawer-w.px]="drawerWidth()"
      role="dialog" aria-label="Artifact workspace" tabindex="-1">
      <div class="drawer-resizer desktop-only-btn"
        role="separator" aria-orientation="vertical" aria-label="Drag to resize artifact preview"
        title="Drag to resize"
        (pointerdown)="startDragResize($event)"
        (pointermove)="onDragResize($event)"
        (pointerup)="endDragResize($event)"
        (pointercancel)="endDragResize($event)"></div>
      <!-- Top Header -->
      <div class="art-head">
        <div style="min-width: 0; flex: 1">
          <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
            <conclave-icon [name]="headerIcon()" color="var(--brand-accent)" [size]="17" />
            <h2 class="art-title">{{ displayTitle() }}</h2>
            @if (detail(); as d) {
              <span hlmBadge variant="accent">v{{ d.artifact.version ?? 1 }}</span>
              <span hlmBadge variant="outline">{{ (d.artifact.render_mode || d.artifact.kind).toUpperCase() }}</span>
            }
          </div>
          @if (detail(); as d) {
            <div class="lbl" style="margin-top: 3px; display: flex; gap: 6px; flex-wrap: wrap">
              <span>{{ d.artifact.name }}</span>
              @if (d.artifact.page_count) {
                <span>· {{ d.artifact.page_count }} {{ d.artifact.kind === 'xlsx' ? 'sheets' : (d.artifact.kind === 'pptx' ? 'slides' : 'pages') }}</span>
              }
              @if (d.artifact.size_bytes) {
                <span>· {{ fmtBytes(d.artifact.size_bytes) }}</span>
              }
              <span>· epoch {{ d.artifact.epoch }}</span>
            </div>
          }
        </div>
        <div style="display: flex; align-items: center; gap: 8px; flex: none">
          <label class="art-size-control desktop-only-btn" title="Adjust preview width">
            <span class="sr-only">Preview width</span>
            <input type="range" class="art-width-slider"
              [min]="minWidth" [max]="maxWidth()" [value]="drawerWidth()"
              (input)="setWidthFromSlider($any($event.target).value)"
              aria-label="Preview width" />
          </label>
          <button hlmBtn variant="ghost" size="icon" type="button" class="desktop-only-btn"
            [title]="isWide() ? 'Compact width' : 'Expand split pane'"
            [attr.aria-label]="isWide() ? 'Compact width' : 'Expand split pane'"
            (click)="togglePresetWidth()">
            <conclave-icon [name]="isWide() ? 'shrink' : 'expand'" [size]="15" />
          </button>
          <button hlmBtn variant="ghost" size="icon" type="button" aria-label="Close artifact drawer"
            (click)="requestClose()">×</button>
        </div>
      </div>

      @if (actionError()) {
        <div class="alert-box" role="alert" style="display: flex; justify-content: space-between; align-items: center; gap: 8px">
          <span>{{ actionError() }}</span>
          <button class="link-btn" type="button" (click)="actionError.set(undefined)">Dismiss</button>
        </div>
      }

      @if (error()) {
        <div class="alert-box" role="alert">{{ error() }}</div>
      } @else if (loading()) {
        <div class="lbl" style="padding: 20px 4px; display: flex; align-items: center; gap: 8px">
          <span class="dot running"></span> Loading artifact…
        </div>
      } @else if (detail(); as d) {
        <!-- Control Bar: Version picker, Compare, Sandbox, Revise, Comments, Download -->
        <div class="art-toolbar">
          @if (d.versions.length > 1) {
            <select class="field-select art-select" aria-label="Artifact version"
              (change)="onVersionSelect($any($event.target))">
              @for (v of d.versions; track v.artifact_id) {
                <option [value]="v.artifact_id" [selected]="v.artifact_id === d.artifact.artifact_id">
                  v{{ v.version }} · {{ whenTime(v.created_at) }}
                </option>
              }
            </select>
            @if (previousVersion(); as prev) {
              <button class="btn small" type="button"
                (click)="compareVersions.emit({ leftId: prev.artifact_id, rightId: d.artifact.artifact_id })">
                <conclave-icon name="compare" [size]="13" />Compare v{{ prev.version }} → v{{ d.artifact.version ?? 1 }}
              </button>
            }
          } @else if (comparableRoomFiles().length) {
            <select class="field-select art-select" aria-label="Compare with another room file"
              (change)="onComparePick(d.artifact.artifact_id, $any($event.target).value); $any($event.target).value = ''">
              <option value="">Compare with…</option>
              @for (f of comparableRoomFiles(); track f.artifact_id) {
                <option [value]="f.artifact_id">{{ f.name }}</option>
              }
            </select>
          }

          <button class="btn small" type="button" (click)="reviseOpen.set(!reviseOpen())">
            <conclave-icon name="wand" [size]="13" />Revise with agent
          </button>
          <button class="btn small" type="button" (click)="openInSandbox.emit(d.artifact)">
            <conclave-icon name="term" [size]="13" />Analyst sandbox
          </button>
          <button class="btn small" type="button" (click)="commentsOpen.set(!commentsOpen())">
            <conclave-icon name="comment" [size]="13" />
            Comments{{ openCommentsCount() ? " (" + openCommentsCount() + ")" : "" }}
          </button>
          <button class="btn small" type="button" (click)="openLineage.emit(d.artifact.artifact_id)">Lineage</button>
          <button class="btn small" type="button" (click)="download(d.artifact)">↓ Download</button>
        </div>

        <!-- Inline Agent Revision Bar -->
        @if (reviseOpen()) {
          <form class="art-subpanel" (submit)="submitRevise($event, d.artifact.artifact_id)">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px">
              <b style="font-size: 12.5px">Revise "{{ d.artifact.title || d.artifact.name }}" with agent</b>
              <button class="link-btn" type="button" (click)="reviseOpen.set(false)">Cancel</button>
            </div>
            <textarea rows="2" class="art-textarea"
              [value]="reviseText()"
              (input)="reviseText.set($any($event.target).value)"
              placeholder="Describe the edit, e.g. add +200bp sensitivity column or highlight leverage breach…"
              required></textarea>
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap">
              @if (openCommentsCount() > 0) {
                <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--soft)">
                  <input type="checkbox" [checked]="includeOpenComments()"
                    (change)="includeOpenComments.set($any($event.target).checked)" />
                  Include {{ openCommentsCount() }} open review comment{{ openCommentsCount() === 1 ? "" : "s" }}
                </label>
              } @else {
                <span class="lbl">Creates v{{ (d.artifact.version ?? 1) + 1 }} in this series with full diff history</span>
              }
              <button class="btn primary small" type="submit" [disabled]="revising() || !reviseText().trim()">
                {{ revising() ? "Launching…" : "Run revision" }}
              </button>
            </div>
            @if (reviseStatus()) {
              <div class="safe-note" style="margin: 0">{{ reviseStatus() }}</div>
            }
          </form>
        }

        <!-- View Switcher when artifact has both interactive/binary preview AND extracted chunks -->
        @if (hasChunkTab()) {
          <div class="art-tabs" role="tablist">
            <button type="button" role="tab" class="art-tab" [class.active]="tab() === 'viewer'"
              [attr.aria-selected]="tab() === 'viewer'" (click)="switchTab('viewer')">
              {{ viewerTabLabel() }}
            </button>
            <button type="button" role="tab" class="art-tab" [class.active]="tab() === 'chunks'"
              [attr.aria-selected]="tab() === 'chunks'" (click)="switchTab('chunks')">
              Extracted text ({{ d.chunks.length }})
            </button>
          </div>
        }

        <!-- Main Viewer Stage -->
        <div class="art-stage">
          @if (tab() === "chunks" && hasChunkTab()) {
            <div style="display: flex; flex-direction: column; gap: 10px">
              @for (ch of d.chunks; track ch.chunk_id) {
                <div class="card" style="padding: 12px"
                  [attr.data-preview-page]="ch.page"
                  [style.border-color]="targetPage() && ch.page === targetPage() ? 'var(--brand-accent)' : null">
                  <div class="lbl" style="font-weight: 600; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center">
                    <span>{{ ch.heading || (ch.page ? 'Page ' + ch.page : 'Section ' + (ch.ord + 1)) }}</span>
                    @if (targetPage() && ch.page === targetPage()) {
                      <span hlmBadge variant="accent">Page {{ ch.page }}</span>
                    }
                  </div>
                  <div style="font-size: 13px; line-height: 1.55; white-space: pre-wrap">{{ ch.text }}</div>
                </div>
              } @empty {
                <div class="empty">No extracted text passages indexed for this artifact.</div>
              }
            </div>
          } @else {
            @switch (renderMode()) {
              @case ("chart") {
                @if (parsedChart(); as spec) {
                  <conclave-chart [spec]="spec" />
                } @else {
                  <pre class="sandbox-source"><code>{{ d.artifact.inline_content }}</code></pre>
                }
              }
              @case ("mermaid") {
                <conclave-mermaid [code]="d.artifact.inline_content || ''" [title]="d.artifact.title || d.artifact.name" />
              }
              @case ("html") {
                <conclave-sandbox-frame [content]="d.artifact.inline_content || rawText()" mode="html"
                  [title]="d.artifact.title || d.artifact.name" />
              }
              @case ("svg") {
                <conclave-sandbox-frame [content]="d.artifact.inline_content || rawText()" mode="svg"
                  [title]="d.artifact.title || d.artifact.name" />
              }
              @case ("markdown") {
                <div class="card" style="padding: 16px">
                  <conclave-markdown [content]="d.artifact.inline_content || rawText() || chunksJoined()" />
                </div>
              }
              @case ("docx") {
                <conclave-office-viewer #officeViewer [spaceId]="spaceId()" [artifactId]="d.artifact.artifact_id"
                  [fileName]="d.artifact.name" kind="docx" [version]="d.artifact.version ?? 1"
                  (saved)="onSavedVersion($event)" />
              }
              @case ("xlsx") {
                <conclave-office-viewer #officeViewer [spaceId]="spaceId()" [artifactId]="d.artifact.artifact_id"
                  [fileName]="d.artifact.name" kind="xlsx" [version]="d.artifact.version ?? 1"
                  (saved)="onSavedVersion($event)" />
              }
              @case ("pptx") {
                <conclave-office-viewer #officeViewer [spaceId]="spaceId()" [artifactId]="d.artifact.artifact_id"
                  [fileName]="d.artifact.name" kind="pptx" [version]="d.artifact.version ?? 1"
                  (saved)="onSavedVersion($event)" />
              }
              @case ("pdf") {
                @if (safePdfUrl(); as url) {
                  <iframe class="pdf-iframe" [src]="url" [attr.title]="d.artifact.name"></iframe>
                } @else if (binaryError()) {
                  <div class="alert-box">{{ binaryError() }}</div>
                } @else {
                  <div class="lbl" style="padding: 20px">Loading PDF…</div>
                }
              }
              @case ("image") {
                @if (imageUrl(); as url) {
                  <div class="image-preview-wrap">
                    <img [src]="url" [alt]="d.artifact.title || d.artifact.name" class="image-preview" />
                  </div>
                } @else if (binaryError()) {
                  <div class="alert-box">{{ binaryError() }}</div>
                } @else {
                  <div class="lbl" style="padding: 20px">Loading image…</div>
                }
              }
              @case ("csv") {
                @if (csvTable().headers.length) {
                  <div class="md-table-wrap" style="margin: 0; max-height: 62vh; overflow: auto">
                    <table class="md-table">
                      <thead>
                        <tr>
                          @for (h of csvTable().headers; track $index) {
                            <th>
                              <button class="link-btn" type="button" style="color: inherit; font-weight: 600"
                                (click)="toggleCsvSort($index)">
                                {{ h }}
                                @if (csvSortCol() === $index) { {{ csvSortDir() === 1 ? "↑" : "↓" }} }
                              </button>
                            </th>
                          }
                        </tr>
                      </thead>
                      <tbody>
                        @for (row of sortedCsvRows(); track $index) {
                          <tr>
                            @for (cell of row; track $index) {
                              <td>{{ cell }}</td>
                            }
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                } @else {
                  <pre class="sandbox-source"><code>{{ rawText() || chunksJoined() }}</code></pre>
                }
              }
              @default {
                @if (rawText() || chunksJoined()) {
                  <pre class="sandbox-source"><code>{{ rawText() || chunksJoined() }}</code></pre>
                } @else {
                  <div class="empty">Binary artifact ({{ d.artifact.kind }}) — click Download or open in Analyst sandbox.</div>
                }
              }
            }
          }
        </div>

        <!-- Anchored Review Comments Drawer Section -->
        @if (commentsOpen()) {
          <section class="art-comments" aria-label="Anchored review comments">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap">
              <b style="font-size: 13px">Review comments ({{ d.comments.length }})</b>
              @if (openCommentsCount() > 0) {
                <button class="btn primary small" type="button" [disabled]="revising()"
                  (click)="sendOpenCommentsToAgent(d.artifact.artifact_id)">
                  <conclave-icon name="wand" [size]="13" />Send {{ openCommentsCount() }} open to agent
                </button>
              }
            </div>
            <div class="art-comment-list">
              @for (c of d.comments; track c.comment_id) {
                <div class="art-comment" [class.resolved]="c.status === 'resolved'">
                  <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap">
                    <span style="font-size: 12px">
                      <b>{{ c.author_name || c.author }}</b>
                      <span class="lbl"> · {{ whenTime(c.created_at) }}</span>
                      @if (anchorLabel(c); as al) {
                        <span hlmBadge variant="outline" class="ml-1">{{ al }}</span>
                      }
                    </span>
                    <button class="link-btn" type="button" style="font-size: 11.5px"
                      (click)="toggleCommentStatus(d.artifact.artifact_id, c)">
                      {{ c.status === "open" ? "Resolve" : "Reopen" }}
                    </button>
                  </div>
                  <div style="font-size: 13px; line-height: 1.45; white-space: pre-wrap; margin-top: 4px">{{ c.body }}</div>
                </div>
              } @empty {
                <div class="empty" style="padding: 8px">No review comments yet. Anchor feedback to a section, page, or cell.</div>
              }
            </div>
            <form class="art-comment-form" (submit)="submitComment($event, d.artifact.artifact_id)">
              <input class="art-anchor-input" [value]="commentAnchor()"
                (input)="commentAnchor.set($any($event.target).value)"
                placeholder="Anchor (optional, e.g. Page 4, Cell C12, Add-on bar)" />
              <div style="display: flex; gap: 6px">
                <input class="art-comment-input" maxlength="2000" [value]="commentBody()"
                  (input)="commentBody.set($any($event.target).value)"
                  placeholder="Add review comment (up to 2,000 chars)…" required />
                <button class="btn primary small" type="submit" [disabled]="postingComment() || !commentBody().trim()">
                  Post
                </button>
              </div>
            </form>
          </section>
        }
      }
    </aside>
  `,
})
export class ArtifactDrawerComponent implements AfterViewInit, OnDestroy {
  readonly spaceId = input.required<string>();
  readonly artifactId = input.required<string>();
  readonly targetPage = input<number | undefined>(undefined);
  readonly allFiles = input<Artifact[]>([]);
  /** M8: Suppress Escape key handling when a modal (Diff / Lineage) is stacked above this drawer. */
  readonly escapeDisabled = input(false);

  readonly closed = output<void>();
  readonly selectArtifact = output<string>();
  readonly compareVersions = output<{ leftId: string; rightId: string }>();
  readonly openLineage = output<string>();
  readonly openInSandbox = output<Artifact>();
  readonly revised = output<string>();

  private readonly sanitizer = inject(DomSanitizer);
  private readonly drawerEl = viewChild<ElementRef<HTMLElement>>("drawerEl");
  private readonly officeViewer = viewChild<OfficeViewerComponent>("officeViewer");
  private readonly prevFocus =
    typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;

  protected readonly fmtBytes = formatBytes;
  protected readonly whenTime = time;

  protected readonly loading = signal(true);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly actionError = signal<string | undefined>(undefined);
  protected readonly detail = signal<ArtifactDetail | undefined>(undefined);
  protected readonly minWidth = 380;
  protected readonly maxWidth = signal(this.computeMaxWidth());
  protected readonly drawerWidth = signal(this.loadSavedWidth());
  protected readonly resizing = signal(false);
  protected readonly isWide = computed(() => this.drawerWidth() >= Math.min(780, this.maxWidth() - 40));
  private dragStartX = 0;
  private dragStartWidth = 580;

  private computeMaxWidth(): number {
    if (typeof window === "undefined") return 1120;
    return Math.max(this.minWidth, Math.min(1240, Math.floor(window.innerWidth * 0.82)));
  }

  private clampWidth(w: number): number {
    return Math.round(Math.max(this.minWidth, Math.min(this.maxWidth(), w)));
  }

  private loadSavedWidth(): number {
    const max = this.computeMaxWidth();
    try {
      const saved = Number(localStorage.getItem("conclave.artifactWidth"));
      if (Number.isFinite(saved) && saved >= this.minWidth) {
        return Math.round(Math.max(this.minWidth, Math.min(max, saved)));
      }
    } catch {
      /* ignore */
    }
    return Math.min(580, max);
  }

  private persistWidth(w: number) {
    try {
      localStorage.setItem("conclave.artifactWidth", String(w));
    } catch {
      /* ignore */
    }
  }

  protected onWindowResize() {
    const nextMax = this.computeMaxWidth();
    this.maxWidth.set(nextMax);
    if (this.drawerWidth() > nextMax) {
      this.drawerWidth.set(nextMax);
    }
  }

  protected setWidthFromSlider(raw: string | number) {
    const w = this.clampWidth(Number(raw));
    this.drawerWidth.set(w);
    this.persistWidth(w);
  }

  protected togglePresetWidth() {
    const target = this.isWide()
      ? this.clampWidth(580)
      : this.clampWidth(Math.min(1040, this.maxWidth()));
    this.drawerWidth.set(target);
    this.persistWidth(target);
  }

  protected startDragResize(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.resizing.set(true);
    this.dragStartX = e.clientX;
    this.dragStartWidth = this.drawerWidth();
  }

  protected onDragResize(e: PointerEvent) {
    if (!this.resizing()) return;
    const delta = this.dragStartX - e.clientX;
    this.drawerWidth.set(this.clampWidth(this.dragStartWidth + delta));
  }

  protected endDragResize(e: PointerEvent) {
    if (!this.resizing()) return;
    this.resizing.set(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    this.persistWidth(this.drawerWidth());
  }

  protected readonly tab = signal<"viewer" | "chunks">("viewer");
  protected readonly commentsOpen = signal(false);
  protected readonly reviseOpen = signal(false);
  protected readonly reviseText = signal("");
  protected readonly includeOpenComments = signal(true);
  protected readonly revising = signal(false);
  protected readonly reviseStatus = signal<string | undefined>(undefined);
  protected readonly commentAnchor = signal("");
  protected readonly commentBody = signal("");
  protected readonly postingComment = signal(false);

  protected readonly rawText = signal("");
  protected readonly imageUrl = signal<string | undefined>(undefined);
  protected readonly safePdfUrl = signal<SafeResourceUrl | undefined>(undefined);
  protected readonly binaryError = signal<string | undefined>(undefined);
  protected readonly csvSortCol = signal<number | null>(null);
  protected readonly csvSortDir = signal<1 | -1>(1);

  private activeBlobUrl?: string;

  protected readonly renderMode = computed(() => {
    const a = this.detail()?.artifact;
    return (a?.render_mode || a?.kind || "file").toLowerCase();
  });

  protected readonly displayTitle = computed(() => {
    const a = this.detail()?.artifact;
    return a?.title || a?.name || "Artifact";
  });

  protected readonly headerIcon = computed(() => {
    const m = this.renderMode();
    if (m === "chart") return "chart" as const;
    if (m === "html" || m === "svg" || m === "json") return "code" as const;
    if (m === "mermaid") return "compare" as const;
    if (m === "csv" || m === "xlsx") return "table" as const;
    return "file" as const;
  });

  protected readonly parsedChart = computed(() =>
    parseChartSpec(this.detail()?.artifact.inline_content),
  );

  protected readonly hasChunkTab = computed(() => {
    const m = this.renderMode();
    const chunks = this.detail()?.chunks.length ?? 0;
    return chunks > 0 && ["docx", "xlsx", "pptx", "pdf", "csv"].includes(m);
  });

  protected readonly viewerTabLabel = computed(() => {
    const m = this.renderMode();
    if (m === "docx" || m === "xlsx" || m === "pptx") return "Interactive viewer";
    if (m === "pdf") return "PDF preview";
    if (m === "csv") return "Data table";
    return "Preview";
  });

  protected readonly previousVersion = computed(() => {
    const d = this.detail();
    if (!d || d.versions.length < 2) return undefined;
    const curVer = d.artifact.version ?? 1;
    return (
      d.versions.find((v) => v.version < curVer) ??
      d.versions.find((v) => v.artifact_id !== d.artifact.artifact_id)
    );
  });

  protected readonly comparableRoomFiles = computed(() => {
    const curId = this.detail()?.artifact.artifact_id;
    return this.allFiles().filter((f) => f.artifact_id !== curId);
  });

  protected readonly openCommentsCount = computed(
    () => (this.detail()?.comments ?? []).filter((c) => c.status === "open").length,
  );

  protected readonly chunksJoined = computed(() =>
    (this.detail()?.chunks ?? []).map((c) => c.text).join("\n\n"),
  );

  protected readonly csvTable = computed(() => parseCsvRows(this.rawText()));

  protected readonly sortedCsvRows = computed(() => {
    const { rows } = this.csvTable();
    const col = this.csvSortCol();
    if (col === null) return rows;
    const dir = this.csvSortDir();
    return [...rows].sort((a, b) => {
      const av = a[col] ?? "";
      const bv = b[col] ?? "";
      const an = Number(av.replace(/[$,%x,]/g, ""));
      const bn = Number(bv.replace(/[$,%x,]/g, ""));
      if (av && bv && Number.isFinite(an) && Number.isFinite(bn)) {
        return (an - bn) * dir;
      }
      return av.localeCompare(bv) * dir;
    });
  });

  constructor() {
    effect((onCleanup) => {
      const sid = this.spaceId();
      const aid = this.artifactId();
      const pg = this.targetPage();
      let cancelled = false;
      this.loading.set(true);
      this.error.set(undefined);
      this.actionError.set(undefined);
      this.detail.set(undefined);
      this.reviseStatus.set(undefined);
      this.rawText.set("");
      this.binaryError.set(undefined);
      this.csvSortCol.set(null);
      this.revokeBlob();
      this.tab.set(pg ? "chunks" : "viewer");

      void api
        .artifactDetail(sid, aid)
        .then(async (res) => {
          if (cancelled) return;
          this.detail.set(res);
          this.loading.set(false);
          const mode = (res.artifact.render_mode || res.artifact.kind || "file").toLowerCase();
          if (res.comments.some((c) => c.status === "open")) {
            this.commentsOpen.set(true);
          }
          if (pg) {
            setTimeout(() => {
              const el = document.querySelector(`[data-preview-page="${pg}"]`);
              el?.scrollIntoView({ behavior: "smooth", block: "center" });
            });
          }
          // Load binary blob for PDF/image or raw UTF-8 text for CSV/JSON/text/markdown/html without inline_content.
          if (mode === "pdf" || mode === "image") {
            try {
              const { bytes, contentType } = await api.artifactBytes(aid);
              if (cancelled) return;
              const blob = new Blob([bytes], { type: contentType });
              const url = URL.createObjectURL(blob);
              this.activeBlobUrl = url;
              if (mode === "image") {
                this.imageUrl.set(url);
              } else {
                const fullUrl = pg ? `${url}#page=${pg}` : url;
                this.safePdfUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(fullUrl));
              }
            } catch (err) {
              if (!cancelled) this.binaryError.set((err as Error).message || "Could not load binary preview.");
            }
          } else if (
            !res.artifact.inline_content &&
            ["csv", "json", "text", "markdown", "html", "svg"].includes(mode)
          ) {
            try {
              const { bytes } = await api.artifactBytes(aid);
              if (cancelled) return;
              const decoded = new TextDecoder().decode(bytes);
              if (mode === "json") {
                try {
                  this.rawText.set(JSON.stringify(JSON.parse(decoded), null, 2));
                } catch {
                  this.rawText.set(decoded);
                }
              } else {
                this.rawText.set(decoded);
              }
            } catch {
              /* fall back to indexed chunks */
            }
          }
        })
        .catch((err) => {
          if (!cancelled) {
            this.loading.set(false);
            this.error.set((err as Error).message || "Could not load artifact.");
          }
        });

      onCleanup(() => {
        cancelled = true;
        this.revokeBlob();
      });
    });
  }

  ngAfterViewInit(): void {
    setTimeout(() => this.drawerEl()?.nativeElement.focus());
  }

  ngOnDestroy(): void {
    this.revokeBlob();
    this.prevFocus?.focus?.();
  }

  private revokeBlob() {
    if (this.activeBlobUrl) {
      URL.revokeObjectURL(this.activeBlobUrl);
      this.activeBlobUrl = undefined;
    }
    this.imageUrl.set(undefined);
    this.safePdfUrl.set(undefined);
  }

  confirmDiscardIfDirty(): boolean {
    if (this.officeViewer()?.hasUnsavedChanges()) {
      return window.confirm("You have unsaved edits in this Office document. Discard changes?");
    }
    return true;
  }

  protected switchTab(next: "viewer" | "chunks") {
    if (next === this.tab()) return;
    if (this.tab() === "viewer" && !this.confirmDiscardIfDirty()) return;
    this.tab.set(next);
  }

  protected requestClose() {
    if (!this.confirmDiscardIfDirty()) return;
    this.closed.emit();
  }

  protected onVersionSelect(sel: HTMLSelectElement) {
    const nextId = sel.value;
    const curId = this.detail()?.artifact.artifact_id;
    if (!nextId || nextId === curId) return;
    if (!this.confirmDiscardIfDirty()) {
      if (curId) sel.value = curId;
      return;
    }
    this.selectArtifact.emit(nextId);
  }

  protected onEscape(e: Event) {
    // M8: Never intercept Escape when a modal (Diff or Lineage) is stacked above the drawer.
    if (this.escapeDisabled()) return;
    e.preventDefault();
    e.stopPropagation();
    this.requestClose();
  }

  protected toggleCsvSort(col: number) {
    if (this.csvSortCol() === col) {
      this.csvSortDir.update((d) => (d === 1 ? -1 : 1));
    } else {
      this.csvSortCol.set(col);
      this.csvSortDir.set(1);
    }
  }

  protected onComparePick(leftId: string, rightId: string) {
    if (!rightId || leftId === rightId) return;
    this.compareVersions.emit({ leftId, rightId });
  }

  protected download(a: Artifact) {
    void api.download({ artifact_id: a.artifact_id, name: a.name }).catch(() => undefined);
  }

  protected onSavedVersion(created: Artifact) {
    this.selectArtifact.emit(created.artifact_id);
  }

  protected anchorLabel(c: ArtifactComment): string {
    const anc = c.anchor || {};
    const parts = Object.entries(anc)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "")
      .map(([k, v]) => (k === "label" ? String(v) : `${k}: ${v}`));
    return parts.join(" · ");
  }

  protected async submitComment(e: Event, artifactId: string) {
    e.preventDefault();
    const body = this.commentBody().trim();
    if (!body || this.postingComment()) return;
    this.postingComment.set(true);
    try {
      const anchorStr = this.commentAnchor().trim();
      const created = await api.addArtifactComment(
        this.spaceId(),
        artifactId,
        body,
        anchorStr ? { label: anchorStr } : {},
      );
      this.detail.update((cur) =>
        cur ? { ...cur, comments: [...cur.comments, created] } : cur,
      );
      this.commentBody.set("");
      this.commentAnchor.set("");
      this.actionError.set(undefined);
    } catch (err) {
      // M9: Show comment errors inline instead of replacing the entire drawer!
      this.actionError.set((err as Error).message || "Could not post comment.");
    } finally {
      this.postingComment.set(false);
    }
  }

  protected async toggleCommentStatus(artifactId: string, c: ArtifactComment) {
    const next = c.status === "open" ? "resolved" : "open";
    try {
      const updated = await api.updateArtifactComment(
        this.spaceId(),
        artifactId,
        c.comment_id,
        next,
      );
      this.detail.update((cur) =>
        cur
          ? {
              ...cur,
              comments: cur.comments.map((x) =>
                x.comment_id === c.comment_id ? { ...x, status: updated.status } : x,
              ),
            }
          : cur,
      );
      this.actionError.set(undefined);
    } catch (err) {
      this.actionError.set((err as Error).message || "Could not update comment.");
    }
  }

  protected async submitRevise(e: Event, artifactId: string) {
    e.preventDefault();
    const instr = this.reviseText().trim();
    if (!instr || this.revising()) return;
    this.revising.set(true);
    this.reviseStatus.set(undefined);
    this.actionError.set(undefined);
    try {
      const run = await api.reviseArtifactWithAgent(this.spaceId(), artifactId, {
        instruction: instr,
        include_open_comments: this.includeOpenComments(),
      });
      this.reviseText.set("");
      this.reviseStatus.set("Revision task started in room feed — a new version will appear when ready.");
      this.revised.emit(run.task_id);
    } catch (err) {
      this.actionError.set((err as Error).message || "Could not launch revision.");
    } finally {
      this.revising.set(false);
    }
  }

  protected async sendOpenCommentsToAgent(artifactId: string) {
    if (this.revising()) return;
    this.revising.set(true);
    this.actionError.set(undefined);
    try {
      const run = await api.reviseArtifactWithAgent(this.spaceId(), artifactId, {
        instruction: "Address all open anchored review comments and produce the next version.",
        include_open_comments: true,
      });
      this.reviseOpen.set(true);
      this.reviseStatus.set("Sent open review comments to agent — revision task started.");
      this.revised.emit(run.task_id);
    } catch (err) {
      this.actionError.set((err as Error).message || "Could not send comments to agent.");
    } finally {
      this.revising.set(false);
    }
  }

  protected async fixRuntimeError(errMsg: string, artifactId: string) {
    if (this.revising()) return;
    this.revising.set(true);
    this.actionError.set(undefined);
    try {
      const run = await api.reviseArtifactWithAgent(this.spaceId(), artifactId, {
        instruction: "Fix the sandboxed preview runtime error and produce a clean next version.",
        include_open_comments: false,
        runtime_error: errMsg,
      });
      this.reviseOpen.set(true);
      this.reviseStatus.set("Sent runtime error to agent — auto-fix task started.");
      this.revised.emit(run.task_id);
    } catch (err) {
      this.actionError.set((err as Error).message || "Could not send error to agent.");
    } finally {
      this.revising.set(false);
    }
  }
}
