import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  OnDestroy,
  output,
  signal,
} from "@angular/core";

import {
  api,
  formatModelShortName,
  getCachedModels,
  THINKING_LABELS,
  type Approval,
  type Artifact,
  type Message,
  type Person,
  type RunState,
  type SourceCitation,
  type StreamActivity,
  type StreamDraft,
  type TaskSteer,
  type TaskStep,
  type ThinkingLevel,
} from "./api";
import { parseChartSpec } from "./chart-spec";
import type { CitationTarget } from "./citation-drawer";
import { HlmBadgeDirective, HlmButtonDirective } from "./hlm";
import { InlineChartComponent } from "./inline-chart";
import { MarkdownComponent } from "./markdown";
import {
  AvatarComponent,
  formatApprovalAction,
  formatBytes,
  groupCitations,
  type GroupedCitation,
  humanToolName,
  IconComponent,
  nameOf,
  time,
} from "./ui";

@Component({
  selector: "conclave-inline-image",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (url(); as src) {
      <button type="button" class="inline-img-card" (click)="open.emit()">
        <img [src]="src" [alt]="name()" />
        <span class="inline-img-cap">{{ name() }} · Click to inspect</span>
      </button>
    }
  `,
})
export class InlineImageCardComponent implements OnDestroy {
  readonly artifactId = input.required<string>();
  readonly name = input.required<string>();
  readonly open = output<void>();

  protected readonly url = signal<string | undefined>(undefined);
  private activeUrl?: string;

  constructor() {
    effect((onCleanup) => {
      const id = this.artifactId();
      let cancelled = false;
      this.revoke();
      void api
        .artifactBytes(id)
        .then(({ bytes, contentType }) => {
          if (cancelled) return;
          const u = URL.createObjectURL(new Blob([bytes], { type: contentType }));
          this.activeUrl = u;
          this.url.set(u);
        })
        .catch(() => undefined);
      onCleanup(() => {
        cancelled = true;
        this.revoke();
      });
    });
  }

  ngOnDestroy(): void {
    this.revoke();
  }

  private revoke() {
    if (this.activeUrl) {
      URL.revokeObjectURL(this.activeUrl);
      this.activeUrl = undefined;
    }
    this.url.set(undefined);
  }
}

const PHASE_TEXT: Record<string, string> = {
  running: "Working",
  asleep: "Waiting",
  delivering: "Posting the answer",
  done: "Done",
  failed: "Couldn't finish",
  cancelled: "Stopped",
};
const FINISHED = ["done", "failed", "cancelled"];

export const phaseOf = (run: RunState | undefined) =>
  run?.workflow?.phase ?? run?.status ?? "running";

/** A task's state, polled every 2 seconds until it finishes (or fetched once after a brief defer when already terminal). */
export function runState(
  taskId: () => string | null,
  live: boolean | (() => boolean) = true,
  deferMs: number | (() => number) = 0,
) {
  const state = signal<RunState | undefined>(undefined);
  effect((onCleanup) => {
    const id = taskId();
    if (!id) return;
    const isLive = typeof live === "function" ? live() : live;
    const delay = typeof deferMs === "function" ? deferMs() : deferMs;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const s = await api.run(id);
        if (stop) return;
        state.set(s);
        if (isLive && !FINISHED.includes(phaseOf(s)))
          timer = setTimeout(tick, 2000);
      } catch {
        if (!stop && isLive) timer = setTimeout(tick, 5000);
      }
    };
    if (delay > 0) {
      timer = setTimeout(() => {
        if (!stop) void tick();
      }, delay);
    } else {
      void tick();
    }
    onCleanup(() => {
      stop = true;
      clearTimeout(timer);
    });
  });
  return state.asReadonly();
}

export type TaskRunSnapshot = {
  taskId: string;
  phase: string;
  role: string;
  steps: TaskStep[];
  steers: TaskSteer[];
};

@Component({
  selector: "conclave-task-card",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AvatarComponent, HlmBadgeDirective, IconComponent],
  template: `
    @if (isMine()) {
      <div class="user-turn" aria-label="Your message">
        <div class="user-bubble">
          @if (m().body["skill_slug"]) {
            <div style="margin-bottom: 4px">
              <span hlmBadge variant="accent">/{{ m().body["skill_slug"] }}</span>
            </div>
          }
          <div class="user-bubble-text">{{ m().body["prompt"] }}</div>
        </div>
        @if (runConfigMeta(); as cfgMeta) {
          <div class="turn-model-meta">{{ cfgMeta }}</div>
        }
        @if (!finished()) {
          <div class="turn-status-row">
            <span class="status">
              <span class="dot" [class]="phase()"></span>
              {{ waiting() ? "Waiting for approval" : (activeStepLabel() || (phaseText[phase()] ?? phase())) }}
            </span>
            @if (m().task_id) {
              <button class="link-btn" type="button" (click)="openTask.emit(m().task_id!)">Details</button>
              <button class="link-btn" type="button" style="color: var(--muted-text)" (click)="stop()">Stop</button>
            }
          </div>
        } @else if (phase() === "failed" || phase() === "cancelled") {
          <div class="turn-status-row">
            <span class="status">
              <span class="dot" [class]="phase()"></span>
              {{ phaseText[phase()] ?? phase() }}
            </span>
            @if (m().task_id) {
              <button class="link-btn" type="button" (click)="openTask.emit(m().task_id!)">Inspect</button>
            }
          </div>
        } @else if (steps().length) {
          <details class="tool-trace">
            <summary>
              <conclave-icon [name]="failedStepCount() ? 'circle' : 'check'" [color]="failedStepCount() ? 'var(--destructive)' : 'var(--ok)'" [size]="12" />
              <span>
                Used {{ steps().length }} {{ steps().length === 1 ? "tool" : "tools" }}
                @if (failedStepCount()) { · {{ failedStepCount() }} failed }
              </span>
              <conclave-icon name="chevron-down" [size]="12" />
            </summary>
            <ol class="step-mini">
              @for (st of steps(); track st.stepId) {
                <li class="step-mini-item" [class.is-failed]="st.status === 'failed'">
                  <button type="button" class="step-mini-btn" (click)="toggleStep(st.stepId)">
                    @if (st.status === "done") {
                      <conclave-icon name="check" color="var(--ok)" [size]="12" />
                    } @else if (st.status === "running" || st.status === "waiting") {
                      <conclave-icon name="spin" color="var(--brand-accent)" [size]="12" />
                    } @else {
                      <conclave-icon name="circle" color="var(--destructive)" [size]="12" />
                    }
                    <span class="step-mini-label">{{ st.label || formatTool(st.tool) }}</span>
                    @if (st.argsPreview || st.detail || st.error) {
                      <conclave-icon name="chevron-down" [size]="11" class="step-mini-chev" />
                    }
                  </button>
                  @if (st.error && !expandedStepIds().has(st.stepId)) {
                    <div class="step-inline-err">{{ st.error }}</div>
                  }
                  @if (expandedStepIds().has(st.stepId)) {
                    <div class="step-log-box">
                      @if (st.argsPreview) {
                        <div><span class="step-log-k">Input:</span> {{ st.argsPreview }}</div>
                      }
                      @if (st.error) {
                        <div class="step-log-err"><span class="step-log-k">Error:</span> {{ st.error }}</div>
                      } @else if (st.detail) {
                        <div><span class="step-log-k">Result:</span> {{ st.detail }}</div>
                      }
                    </div>
                  }
                </li>
              }
            </ol>
            @if (m().task_id) {
              <button class="link-btn" type="button" style="font-size: 11.5px; margin-top: 2px" (click)="openTask.emit(m().task_id!)">
                Open task details →
              </button>
            }
          </details>
        }
        @if (finished() && appliedSteers().length) {
          <div class="applied-steers-list">
            @for (st of appliedSteers(); track st.steerId) {
              <div class="steer-bubble applied">
                <div class="user-bubble-text">{{ st.text }}</div>
                <div class="steer-meta">
                  <conclave-icon name="check" color="var(--ok)" [size]="11" />
                  <span>Steer read by agent</span>
                </div>
              </div>
            }
          </div>
        }
        @if (error()) {
          <div class="alert-box" role="alert" style="margin-top: 6px">{{ error() }}</div>
        }
      </div>
    } @else {
      <div class="msg" aria-label="Room prompt">
        <conclave-avatar [pid]="m().author" [name]="author()" />
        <div style="flex: 1; min-width: 0">
          <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12.5px">
            <b>{{ author() }}</b>
            <span class="lbl">{{ when() }}</span>
            @if (m().body["skill_slug"]) {
              <span hlmBadge variant="accent">/{{ m().body["skill_slug"] }}</span>
            }
            @if (runConfigMeta(); as cfgMeta) {
              <span class="turn-model-meta">{{ cfgMeta }}</span>
            }
            @if (!finished() || phase() === "failed" || phase() === "cancelled") {
              <span class="status">
                <span class="dot" [class]="phase()"></span>
                {{ waiting() ? "Waiting for approval" : (phaseText[phase()] ?? phase()) }}
              </span>
            }
            @if (m().task_id && (!finished() || phase() === "failed" || phase() === "cancelled" || !steps().length)) {
              <button class="link-btn task-details-link" type="button" style="font-size: 11.5px" (click)="openTask.emit(m().task_id!)">Details</button>
            }
            @if (!finished() && m().task_id && m().author.startsWith("svc:")) {
              <button class="link-btn" type="button" style="font-size: 11.5px; color: var(--muted-text)" (click)="stop()">Stop</button>
            }
          </div>
          <div class="text">{{ m().body["prompt"] }}</div>
          @if (finished() && steps().length) {
            <details class="tool-trace" style="margin-top: 4px">
              <summary>
                <conclave-icon [name]="failedStepCount() ? 'circle' : 'check'" [color]="failedStepCount() ? 'var(--destructive)' : 'var(--ok)'" [size]="12" />
                <span>
                  Used {{ steps().length }} {{ steps().length === 1 ? "tool" : "tools" }}
                  @if (failedStepCount()) { · {{ failedStepCount() }} failed }
                </span>
                <conclave-icon name="chevron-down" [size]="12" />
              </summary>
              <ol class="step-mini">
                @for (st of steps(); track st.stepId) {
                  <li class="step-mini-item" [class.is-failed]="st.status === 'failed'">
                    <button type="button" class="step-mini-btn" (click)="toggleStep(st.stepId)">
                      <conclave-icon [name]="st.status === 'done' ? 'check' : 'circle'" [color]="st.status === 'done' ? 'var(--ok)' : (st.status === 'failed' ? 'var(--destructive)' : 'var(--muted-text)')" [size]="12" />
                      <span class="step-mini-label">{{ st.label || formatTool(st.tool) }}</span>
                    </button>
                    @if (st.error && !expandedStepIds().has(st.stepId)) {
                      <div class="step-inline-err">{{ st.error }}</div>
                    }
                    @if (expandedStepIds().has(st.stepId)) {
                      <div class="step-log-box">
                        @if (st.argsPreview) {
                          <div><span class="step-log-k">Input:</span> {{ st.argsPreview }}</div>
                        }
                        @if (st.error) {
                          <div class="step-log-err"><span class="step-log-k">Error:</span> {{ st.error }}</div>
                        } @else if (st.detail) {
                          <div><span class="step-log-k">Result:</span> {{ st.detail }}</div>
                        }
                      </div>
                    }
                  </li>
                }
              </ol>
              @if (m().task_id) {
                <button class="link-btn" type="button" style="font-size: 11.5px; margin-top: 2px" (click)="openTask.emit(m().task_id!)">
                  Open task details →
                </button>
              }
            </details>
          }
          @if (error()) {
            <div class="alert-box" role="alert" style="margin-top: 6px">{{ error() }}</div>
          }
        </div>
      </div>
    }
  `,
})
export class TaskCardComponent {
  readonly m = input.required<Message>();
  readonly people = input.required<Person[]>();
  readonly me = input.required<string>();
  readonly knownStatus = input<string | undefined>(undefined);
  readonly openTask = output<string>();
  readonly runUpdated = output<TaskRunSnapshot>();

  protected readonly phaseText = PHASE_TEXT;
  protected readonly formatTool = humanToolName;
  private readonly isKnownFinished = computed(() =>
    FINISHED.includes(this.knownStatus() ?? ""),
  );
  // Active tasks poll immediately; already-finished turns defer a single lightweight Postgres step check
  // so chat switching never fires an N+1 burst that starves presence or messages.
  private readonly run = runState(
    () => this.m().task_id,
    () => !this.isKnownFinished(),
    () => (this.isKnownFinished() ? 180 : 0),
  );
  protected readonly phase = computed(() => {
    const r = this.run();
    if (r) return phaseOf(r);
    return this.knownStatus() ?? "idle";
  });
  protected readonly steps = computed(() => this.run()?.workflow?.steps ?? []);
  protected readonly failedStepCount = computed(
    () => this.steps().filter((s) => s.status === "failed").length,
  );
  protected readonly appliedSteers = computed(() =>
    (this.run()?.workflow?.steers ?? []).filter((s) => s.applied),
  );
  protected readonly activeStepLabel = computed(() => {
    const running = this.steps().find((s) => s.status === "running" || s.status === "waiting");
    return running?.label;
  });
  protected readonly isMine = computed(() => this.m().author === this.me());
  protected readonly waiting = computed(
    () =>
      this.run()?.workflow?.phase === "asleep" &&
      (this.run()?.workflow?.pendingApprovals ?? 0) > 0,
  );
  protected readonly finished = computed(
    () => this.phase() === "idle" || FINISHED.includes(this.phase()),
  );
  protected readonly author = computed(() =>
    nameOf(this.people(), this.m().author),
  );
  protected readonly when = computed(() => time(this.m().created_at));
  protected readonly runConfigMeta = computed(() => {
    const b = this.m().body;
    const mid = typeof b["model_id"] === "string" ? b["model_id"].trim() : "";
    const th = typeof b["thinking_level"] === "string" ? b["thinking_level"].trim() : "";
    const parts: string[] = [];
    if (mid) parts.push(formatModelShortName(mid, getCachedModels()));
    if (th && th in THINKING_LABELS) {
      parts.push(`Thinking: ${THINKING_LABELS[th as ThinkingLevel]}`);
    }
    return parts.join(" · ");
  });
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly expandedStepIds = signal<Set<string>>(new Set());

  constructor() {
    effect(() => {
      const r = this.run();
      const tid = this.m().task_id;
      if (!tid || !r) return;
      this.runUpdated.emit({
        taskId: tid,
        phase: phaseOf(r),
        role: r.role || "lead",
        steps: r.workflow?.steps ?? [],
        steers: r.workflow?.steers ?? [],
      });
    });
  }

  protected toggleStep(stepId: string) {
    this.expandedStepIds.update((cur) => {
      const next = new Set(cur);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  }

  protected async stop() {
    this.error.set(undefined);
    try {
      await api.cancelRun(this.m().task_id!);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }
}

@Component({
  selector: "conclave-agent-card",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, InlineChartComponent, InlineImageCardComponent, MarkdownComponent],
  template: `
    <article class="ai-turn" [class.note]="m().body['note']" aria-label="Assistant response">
      <div class="ai-head">
        <span class="ai-badge-icon"><conclave-icon name="spark" color="var(--brand-accent)" [size]="13" /></span>
        <b>{{ author() }}</b>
        <span class="lbl">{{ when() }}</span>
        @if (m().body["released"]) {
          <span class="pill done">Released</span>
        }
        @if (m().body["shared_by_name"]) {
          <span class="lbl" style="margin-left: auto">Shared by {{ m().body["shared_by_name"] }}</span>
        }
      </div>
      @if (m().body["note"]) {
        <p class="lbl" style="margin: 4px 0 2px">{{ m().body["note"] }}</p>
      }
      @if (m().body["playbook_diff"]; as diff) {
        <div [class]="m().body['material_change'] ? 'safe-note' : 'lbl'"
          style="margin: 6px 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px">
          <span>
            @if (m().body["material_change"]) {
              <b>{{ m().body["playbook_name"] || m().body["playbook_slug"] }} · Changes since last brief:</b>
              {{ (diff["reasons"] || []).join(" · ") }}
            } @else {
              {{ m().body["playbook_name"] || m().body["playbook_slug"] }} · No material change since previous brief
            }
          </span>
          @if (m().body["playbook_id"] && m().body["playbook_run_id"] && m().body["previous_run_id"]) {
            <button class="btn small" type="button" (click)="compareRuns.emit({
              playbookId: m().body['playbook_id'],
              leftRunId: m().body['previous_run_id'],
              rightRunId: m().body['playbook_run_id']
            })">
              <conclave-icon name="compare" [size]="13" />Compare runs
            </button>
          }
        </div>
      }
      <div class="ai-body">
        <conclave-markdown [content]="m().body['text'] || ''" />
      </div>
      @for (ch of inlineCharts(); track ch.artifact.artifact_id) {
        <div style="margin: 8px 0">
          @defer (on immediate) {
            <conclave-chart [spec]="ch.spec" [compact]="true" [showExpand]="true"
              (expand)="openArtifact.emit(ch.artifact.artifact_id)" />
          } @loading (after 60ms; minimum 120ms) {
            <div class="skel-card" aria-hidden="true"><span class="skel" style="height: 140px; width: 100%"></span></div>
          } @error {
            <div class="alert-box">Couldn't load interactive chart module. Reload the page to retry.</div>
          }
        </div>
      }
      @for (img of inlineImages(); track img.artifact_id) {
        <div style="margin: 8px 0">
          <conclave-inline-image [artifactId]="img.artifact_id" [name]="img.title || img.name"
            (open)="openArtifact.emit(img.artifact_id)" />
        </div>
      }
      @if (hasProvenance()) {
        <div class="chips answer-chips" style="margin-top: 8px">
          @for (grp of groupedSources(); track grp.key) {
            <button class="chip" type="button" title="Click to inspect cited source"
              (click)="inspectCitation.emit({
                source: grp.items[0]!,
                allSources: grp.items,
                label: grp.label,
                artifactId: grp.artifactId,
                messageId: m().message_id,
                taskId: m().task_id
              })">
              @if (grp.server === "room_files") {
                <conclave-icon name="file" [size]="12" color="var(--muted-text)" />
              }
              <span>{{ grp.label }}</span>
              <span class="lbl">· {{ grp.badge }}</span>
            </button>
          }
          @for (id of artifacts(); track id) {
            <span class="chip-group">
              <button class="chip" type="button" title="Open in Artifact Drawer" (click)="openArtifact.emit(id)">
                <conclave-icon [name]="artifactIcon(id)" [size]="13" color="var(--brand-accent)" />
                <span>{{ named(id) }}</span>
                @if (versionOf(id); as ver) {
                  <span class="lbl">v{{ ver }}</span>
                }
              </button>
              <button class="chip chip-dl" type="button" title="Download" aria-label="Download artifact" (click)="download(id)">↓</button>
            </span>
          }
        </div>
      }
      <div class="ai-actions">
        <button class="ai-act-btn" type="button" (click)="copyAnswer()">
          {{ copied() ? "Copied" : "Copy" }}
        </button>
        @if (spaceKind() === "division") {
          <button class="ai-act-btn" type="button" (click)="openThread.emit(m())">
            {{ (m().reply_count ?? 0) > 0 ? m().reply_count + " replies" : "Reply" }}
          </button>
        }
        <button class="ai-act-btn" type="button" title="Pin to room context" (click)="pin.emit(m())">
          <conclave-icon name="pin" [size]="11" />Pin
        </button>
        <button class="ai-act-btn" type="button" (click)="share.emit(m())">
          {{ spaceKind() === "personal" ? "Share to room" : "Share" }}
        </button>
        @if (hasLineage()) {
          <button class="ai-act-btn" type="button" (click)="openLineage.emit(m().message_id)">
            Lineage
          </button>
        }
      </div>
    </article>
  `,
})
export class AgentCardComponent {
  readonly m = input.required<Message>();
  readonly people = input.required<Person[]>();
  readonly files = input.required<Artifact[]>();
  readonly spaceKind = input<"personal" | "private" | "division">("private");
  readonly share = output<Message>();
  readonly pin = output<Message>();
  readonly compareRuns = output<{ playbookId: string; leftRunId: string; rightRunId: string }>();
  readonly openThread = output<Message>();
  readonly openLineage = output<string>();
  readonly openArtifact = output<string>();
  readonly inspectCitation = output<CitationTarget>();

  protected readonly copied = signal(false);
  protected readonly artifacts = computed<string[]>(
    () => this.m().body["artifacts"] ?? [],
  );
  protected readonly attachedRecords = computed<Artifact[]>(() => {
    const byId = new Map(this.files().map((f) => [f.artifact_id, f]));
    return this.artifacts()
      .map((id) => byId.get(id))
      .filter((x): x is Artifact => Boolean(x));
  });
  protected readonly inlineCharts = computed(() =>
    this.attachedRecords()
      .filter((a) => (a.render_mode || a.kind) === "chart" && Boolean(a.inline_content))
      .map((artifact) => ({ artifact, spec: parseChartSpec(artifact.inline_content) }))
      .filter((x): x is { artifact: Artifact; spec: NonNullable<ReturnType<typeof parseChartSpec>> } => Boolean(x.spec)),
  );
  protected readonly inlineImages = computed(() =>
    this.attachedRecords().filter((a) => (a.render_mode || a.kind) === "image"),
  );
  protected readonly sources = computed<SourceCitation[]>(
    () => this.m().body["sources"] ?? [],
  );
  protected readonly groupedSources = computed<GroupedCitation[]>(() =>
    groupCitations(this.sources(), this.files()),
  );
  protected readonly hasProvenance = computed(
    () => this.sources().length > 0 || this.artifacts().length > 0,
  );
  protected readonly hasLineage = computed(
    () =>
      this.hasProvenance() ||
      (this.m().label_ids?.length ?? 0) > 0 ||
      Boolean(this.m().body["released"]) ||
      Boolean(this.m().body["shared_from"]),
  );
  protected readonly when = computed(() => time(this.m().created_at));
  protected readonly author = computed(() => {
    const a = this.m().author;
    if (a === "agent:lead") return "Conclave";
    return a.startsWith("agent:")
      ? `${a[6]!.toUpperCase()}${a.slice(7)}`
      : nameOf(this.people(), a);
  });

  protected copyAnswer() {
    const txt = String(this.m().body["text"] ?? "");
    if (!txt || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(txt).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 1600);
    }).catch(() => undefined);
  }

  protected named(id: string) {
    const f = this.files().find((x) => x.artifact_id === id);
    return f?.title || f?.name || id;
  }

  protected versionOf(id: string): number | null {
    const v = this.files().find((x) => x.artifact_id === id)?.version;
    return v && v > 1 ? v : null;
  }

  protected artifactIcon(id: string) {
    const m = (this.files().find((x) => x.artifact_id === id)?.render_mode || "").toLowerCase();
    if (m === "chart") return "chart" as const;
    if (m === "html" || m === "svg") return "code" as const;
    if (m === "mermaid") return "compare" as const;
    if (m === "xlsx" || m === "csv") return "table" as const;
    return "file" as const;
  }

  protected download(id: string) {
    void api
      .download({ artifact_id: id, name: this.named(id) })
      .catch(() => undefined);
  }
}

@Component({
  selector: "conclave-approval-card",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: `
    <article class="card warn" aria-label="Approval request">
      <div class="who">
        <conclave-icon [name]="isEmail() ? 'mail' : 'shield'" color="var(--warn-ink)" />
        <b>{{ actionTitle() }}{{ recipients() }}?</b>
      </div>
      @if (m().body["subject"]) {
        <p style="margin: 8px 0 0; font-size: 14px"><b>{{ m().body["subject"] }}</b></p>
      }
      @if (m().body["path"]) {
        <p class="mono" style="margin: 6px 0 0; font-size: 13px">{{ m().body["path"] }}</p>
      }
      @if (m().body["preview"]) {
        <p style="margin: 4px 0 0; font-size: 14px; color: var(--soft); white-space: pre-wrap">{{ m().body["preview"] }}</p>
      }
      @if (error()) {
        <div class="alert-box" role="alert" style="margin-top: 8px">{{ error() }}</div>
      }
      @if (m().body["approver"] === me() || pending()) {
        @if (done()) {
          <p class="lbl" style="margin-top: 10px">{{ doneMessage() }}</p>
        } @else if (pending()) {
          <p style="margin: 10px 0 4px; font-size: 13px; color: var(--soft)">
            @if (stageSummary()) {
              {{ stageSummary() }}
            } @else if (isEmail()) {
              Only you can approve: it goes out with your authority. Everyone it goes to can read every source.
            } @else {
              Requires your policy sign-off before execution proceeds.
            }
          </p>
          <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px">
            <button class="btn primary" type="button" [disabled]="busy()" (click)="decide(true)">Approve</button>
            <button class="btn" type="button" [disabled]="busy()" (click)="decide(false)">Decline</button>
            <button class="btn" type="button" (click)="openPreview()">{{ isEmail() ? "Preview email" : "Inspect details" }}</button>
          </div>
        } @else {
          <p class="lbl" style="margin-top: 10px">Decided.</p>
        }
      } @else {
        <p style="margin: 6px 0 0; font-size: 14px; color: var(--soft)">
          @if (stageSummary() || !isEmail()) {
            Awaiting required policy approval before this action can proceed.
          } @else {
            Only {{ approverName() }} can approve this, because it would go out with their authority.
          }
        </p>
      }
    </article>

    @if (previewOpen()) {
      <div class="overlay" role="dialog" aria-modal="true" [attr.aria-label]="isEmail() ? 'Preview email' : 'Approval details'" (click)="previewOpen.set(false)">
        <div class="dialog" style="max-width: 580px" (click)="$event.stopPropagation()">
          <div style="display: flex; justify-content: space-between; align-items: center">
            <h2 style="display: flex; align-items: center; gap: 8px">
              <conclave-icon [name]="isEmail() ? 'mail' : 'shield'" color="var(--warn-ink)" />
              {{ isEmail() ? "Email preview" : "Approval details" }}
            </h2>
            <button class="btn small" type="button" (click)="previewOpen.set(false)">×</button>
          </div>
          @if (isEmail()) {
            <div class="lbl"><b>To:</b> {{ recipientsList() }}</div>
            <div class="lbl"><b>Subject:</b> {{ m().body["subject"] || "(no subject)" }}</div>
          } @else {
            <div class="lbl"><b>Tool:</b> {{ friendlyTool() }}</div>
          }
          @if (m().body["integrity"] === "untrusted_data_read") {
            <div class="lbl" style="color: var(--warn-ink)">
              Generated after reading external data — inspect carefully before approving.
            </div>
          }
          <pre class="email-body">{{ previewBody() || "Loading details…" }}</pre>
          <div class="actions">
            <button class="btn" type="button" (click)="previewOpen.set(false)">Close</button>
            @if (pending() && !done()) {
              <button class="btn" type="button" [disabled]="busy()" (click)="decide(false, true)">Decline</button>
              <button class="btn primary" type="button" [disabled]="busy()" (click)="decide(true, true)">
                {{ isEmail() ? "Approve & send" : "Approve" }}
              </button>
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class ApprovalCardComponent {
  readonly m = input.required<Message>();
  readonly people = input.required<Person[]>();
  readonly me = input.required<string>();
  readonly mine = input.required<Approval[]>();

  protected readonly busy = signal(false);
  protected readonly done = signal<Approval | undefined>(undefined);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly previewOpen = signal(false);
  protected readonly previewBody = signal<string | undefined>(undefined);
  protected readonly pending = computed(() =>
    this.mine().some((a) => a.approval_id === this.m().body["approval_id"]),
  );
  protected readonly isEmail = computed(
    () =>
      this.m().body["tool"] === "actions.email_send" ||
      Boolean(this.m().body["to"]?.length),
  );
  protected readonly actionTitle = computed(() =>
    formatApprovalAction(this.m().body["action"], this.m().body["tool"]),
  );
  protected readonly friendlyTool = computed(() =>
    humanToolName(this.m().body["tool"] || this.m().body["action"]),
  );
  protected readonly stageSummary = computed(() => {
    const stages = this.m().body["stages"] as { role: string }[] | undefined;
    if (!stages || stages.length <= 1) return undefined;
    return `Multi-stage policy (${stages.map((s) => s.role).join(" → ")}). Approve your stage to advance.`;
  });
  protected readonly doneMessage = computed(() => {
    const res = this.done();
    if (!res) return "";
    if (res.status === "approved") return "Approved (all stages complete).";
    if (res.status === "declined") return "You declined this.";
    const nextIdx = res.current_stage ?? 1;
    const nextRole = res.stages?.[nextIdx]?.role;
    return nextRole
      ? `Stage approved · waiting on ${nextRole} sign-off.`
      : "Stage approved · waiting on next approver.";
  });
  protected readonly approverName = computed(() =>
    nameOf(this.people(), this.m().body["approver"]),
  );
  protected readonly recipientsList = computed(() => {
    const to: string[] = this.m().body["to"] ?? [];
    return to.map((p) => nameOf(this.people(), p)).join(", ");
  });
  protected readonly recipients = computed(() => {
    const list = this.recipientsList();
    return list ? ` to ${list}` : "";
  });

  protected async openPreview() {
    this.previewOpen.set(true);
    this.previewBody.set(undefined);
    try {
      const full = await api.approval(this.m().body["approval_id"]);
      this.previewBody.set(
        full.summary["body"] ||
          full.summary["preview"] ||
          JSON.stringify(full.summary["args"] ?? full.summary, null, 2),
      );
    } catch {
      this.previewBody.set(this.m().body["preview"] || "(preview unavailable)");
    }
  }

  protected async decide(allow: boolean, closeModal = false) {
    this.busy.set(true);
    this.error.set(undefined);
    try {
      this.done.set(await api.decide(this.m().body["approval_id"], allow));
      if (closeModal) this.previewOpen.set(false);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}

@Component({
  selector: "conclave-stream-card",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButtonDirective, IconComponent, MarkdownComponent],
  template: `
    <article class="ai-turn streaming" aria-live="polite" aria-label="Live assistant response">
      <div class="ai-head">
        <span class="ai-badge-icon"><conclave-icon name="spark" color="var(--brand-accent)" [size]="13" /></span>
        <b>{{ roleLabel() }}</b>
        <span class="dot running"></span>
        <span class="lbl stream-shimmer">{{ draft().text ? "Responding" : "Thinking" }}</span>
        <div style="margin-left: auto; display: flex; align-items: center; gap: 6px">
          @if (draft().activities.length) {
            <button class="ai-act-btn" type="button" (click)="openTask.emit(draft().task_id)">Details</button>
          }
          <button hlmBtn variant="ghost" size="sm" type="button" (click)="stop()">Stop</button>
        </div>
      </div>

      @if (draft().thinking) {
        <details class="thinking-box">
          <summary>Reasoning</summary>
          <div class="thinking-body">{{ draft().thinking }}</div>
        </details>
      }

      @if (draft().text) {
        <div class="ai-body">
          <conclave-markdown [content]="draft().text" [streaming]="true" />
        </div>
      }

      @if (draft().activities.length) {
        <div class="step-stack" [class.collapsed]="stepsCollapsed()">
          <button type="button" class="step-stack-head"
            [attr.aria-expanded]="!stepsCollapsed()"
            (click)="stepsCollapsed.set(!stepsCollapsed())">
            @if (runningStep()) {
              <span class="dot running" style="width: 6px; height: 6px"></span>
            } @else if (failedCount() > 0) {
              <span class="dot failed" style="width: 6px; height: 6px"></span>
            } @else {
              <conclave-icon name="check" color="var(--ok)" [size]="12" />
            }
            <span class="step-stack-title">{{ headerSummary() }}</span>
            <span class="step-stack-meta">
              {{ draft().activities.length }} {{ draft().activities.length === 1 ? "step" : "steps" }}
              @if (failedCount() > 0) {
                <span class="step-err-count">· {{ failedCount() }} failed</span>
              }
            </span>
            <conclave-icon name="chevron-down" [size]="12" class="step-stack-chev" />
          </button>

          @if (!stepsCollapsed()) {
            <ol class="step-stack-list">
              @for (act of draft().activities; track act.step_id) {
                <li class="step-stack-row" [class.is-failed]="act.status === 'failed'" [class.is-running]="act.status === 'running'">
                  <button type="button" class="step-stack-item-btn" (click)="toggleStep(act.step_id)">
                    <span class="step-stack-icon">
                      @if (act.status === "done") {
                        <conclave-icon name="check" color="var(--ok)" [size]="12" />
                      } @else if (act.status === "running") {
                        <span class="dot running" style="width: 6px; height: 6px"></span>
                      } @else if (act.status === "waiting") {
                        <span class="dot asleep" style="width: 6px; height: 6px"></span>
                      } @else {
                        <span class="dot failed" style="width: 6px; height: 6px"></span>
                      }
                    </span>
                    <span class="step-stack-body">
                      <span class="step-stack-label">{{ act.label || formatTool(act.tool) }}</span>
                      @if (act.args_preview && !expandedIds().has(act.step_id)) {
                        <span class="step-stack-hint">{{ act.args_preview }}</span>
                      }
                    </span>
                    @if (act.status === "failed") {
                      <span class="step-badge-err">Failed</span>
                    }
                    <conclave-icon name="chevron-down" [size]="11" class="step-row-chev" [class.open]="expandedIds().has(act.step_id)" />
                  </button>
                  @if (act.error && !expandedIds().has(act.step_id)) {
                    <div class="step-inline-err" (click)="toggleStep(act.step_id)">{{ act.error }}</div>
                  }
                  @if (expandedIds().has(act.step_id)) {
                    <div class="step-log-box">
                      <div><span class="step-log-k">Tool:</span> {{ formatTool(act.tool) }} <span class="mono" style="opacity: 0.7">({{ act.tool }})</span></div>
                      @if (act.args_preview) {
                        <div><span class="step-log-k">Input:</span> {{ act.args_preview }}</div>
                      }
                      @if (act.error) {
                        <div class="step-log-err"><span class="step-log-k">Error:</span> {{ act.error }}</div>
                      } @else if (act.detail) {
                        <div><span class="step-log-k">Output:</span> {{ act.detail }}</div>
                      } @else {
                        <div class="lbl">{{ act.status === "running" ? "Running…" : "No extra log output." }}</div>
                      }
                    </div>
                  }
                </li>
              }
            </ol>
          }
        </div>
      }
    </article>
  `,
})
export class LiveStreamCardComponent {
  readonly draft = input.required<StreamDraft>();
  readonly openTask = output<string>();

  protected readonly formatTool = humanToolName;
  protected readonly stepsCollapsed = signal(false);
  protected readonly expandedIds = signal<Set<string>>(new Set());

  protected readonly roleLabel = computed(() => {
    const r = this.draft().role || "lead";
    return r === "lead" ? "Conclave" : `${r[0]!.toUpperCase()}${r.slice(1)}`;
  });
  protected readonly runningStep = computed<StreamActivity | undefined>(() =>
    [...this.draft().activities].reverse().find((a) => a.status === "running" || a.status === "waiting"),
  );
  protected readonly failedCount = computed(
    () => this.draft().activities.filter((a) => a.status === "failed").length,
  );
  protected readonly headerSummary = computed(() => {
    const cur = this.runningStep();
    if (cur) return cur.label || humanToolName(cur.tool);
    const last = this.draft().activities[this.draft().activities.length - 1];
    return last ? (last.label || humanToolName(last.tool)) : "Agent activity";
  });

  protected toggleStep(stepId: string) {
    this.expandedIds.update((cur) => {
      const next = new Set(cur);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  }

  protected stop() {
    void api.cancelRun(this.draft().task_id).catch(() => undefined);
  }
}

@Component({
  selector: "conclave-message",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AvatarComponent,
    IconComponent,
    TaskCardComponent,
    AgentCardComponent,
    ApprovalCardComponent,
  ],
  host: { style: "display: contents" },
  template: `
    @switch (m().kind) {
      @case ("event") {
        @if (m().body["kind_detail"] === "earlier_epoch_finished") {
          <article class="card" aria-label="Task from before the change">
            <div style="font-size: 14px">
              <b>Task from an earlier group finished</b>
              <span class="lbl"> · started by {{ requesterName() }} before the room changed</span>
            </div>
            <p style="margin: 8px 0 0; font-size: 14px; color: var(--soft)">
              Work started for an earlier group goes back to the person who asked for it. {{ requesterName() }} has the result and can run it again for this room.
            </p>
          </article>
        } @else {
          <div class="event" role="status">{{ m().body["text"] }}</div>
        }
      }
      @case ("task") {
        <conclave-task-card [m]="m()" [people]="people()" [me]="me()" [knownStatus]="knownStatus()"
          (openTask)="openTask.emit($event)" (runUpdated)="runUpdated.emit($event)" />
        @if (attachments().length) {
          <div class="chips" style="margin: -8px 0 4px 4px">
            @for (att of attachments(); track att.artifact_id) {
              <button class="chip" type="button" (click)="previewFile.emit(att.artifact_id)">
                <conclave-icon name="file" [size]="13" />
                {{ att.name }}
                @if (att.page_count) { · {{ att.page_count }}p }
              </button>
            }
          </div>
        }
      }
      @case ("agent") {
        <conclave-agent-card [m]="m()" [people]="people()" [files]="files()" [spaceKind]="spaceKind()"
          (share)="share.emit($event)" (pin)="pin.emit($event)" (compareRuns)="compareRuns.emit($event)"
          (openThread)="openThread.emit($event)" (openLineage)="openLineage.emit($event)"
          (openArtifact)="previewFile.emit($event)"
          (inspectCitation)="inspectCitation.emit($event)" />
      }
      @case ("approval") { <conclave-approval-card [m]="m()" [people]="people()" [me]="me()" [mine]="approvals()" /> }
      @default {
        <div class="msg">
          <conclave-avatar [pid]="m().author" [name]="author()" />
          <div>
            <div style="font-size: 13px"><b>{{ author() }}</b> <span class="lbl">{{ when() }}</span></div>
            <div class="text">{{ m().body["text"] }}</div>
            @if (attachments().length) {
              <div class="chips" style="margin-top: 8px">
                @for (att of attachments(); track att.artifact_id) {
                  <button class="chip" type="button" (click)="previewFile.emit(att.artifact_id)">
                    <conclave-icon name="file" [size]="13" />
                    <b>{{ att.name }}</b>
                    @if (att.page_count) { · {{ att.page_count }} {{ att.kind === 'xlsx' ? 'sheets' : 'pages' }} }
                    @if (att.size_bytes) { · {{ fmtBytes(att.size_bytes) }} }
                  </button>
                }
              </div>
            }
            @if (spaceKind() === "division" && !inThread()) {
              <button class="link-btn" type="button" style="margin-top: 4px" (click)="openThread.emit(m())">
                {{ (m().reply_count ?? 0) > 0 ? m().reply_count + " replies in thread" : "Reply in thread" }}
              </button>
            }
          </div>
        </div>
      }
    }
  `,
})
export class MessageComponent {
  readonly m = input.required<Message>();
  readonly people = input.required<Person[]>();
  readonly me = input.required<string>();
  readonly approvals = input.required<Approval[]>();
  readonly files = input.required<Artifact[]>();
  readonly spaceKind = input<"personal" | "private" | "division">("private");
  readonly knownStatus = input<string | undefined>(undefined);
  readonly inThread = input(false);
  readonly openTask = output<string>();
  readonly share = output<Message>();
  readonly pin = output<Message>();
  readonly compareRuns = output<{ playbookId: string; leftRunId: string; rightRunId: string }>();
  readonly openThread = output<Message>();
  readonly openLineage = output<string>();
  readonly previewFile = output<string>();
  readonly inspectCitation = output<CitationTarget>();
  readonly rerun = output<string>();
  readonly runUpdated = output<TaskRunSnapshot>();

  protected readonly fmtBytes = formatBytes;
  protected readonly attachments = computed<
    { artifact_id: string; name: string; kind?: string; size_bytes?: number; page_count?: number }[]
  >(() => (Array.isArray(this.m().body["attachments"]) ? this.m().body["attachments"] : []));
  protected readonly author = computed(() =>
    nameOf(this.people(), this.m().author),
  );
  protected readonly requesterName = computed(() =>
    nameOf(this.people(), this.m().body["requested_by"] ?? ""),
  );
  protected readonly when = computed(() => time(this.m().created_at));
}
