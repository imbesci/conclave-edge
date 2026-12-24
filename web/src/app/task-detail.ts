import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from "@angular/core";

import { ApiError, api, type Artifact, type TaskDetails } from "./api";
import {
  CitationDrawerComponent,
  type CitationTarget,
} from "./citation-drawer";
import { groupCitations, type GroupedCitation, humanToolName, IconComponent } from "./ui";

const FINISHED = ["done", "failed", "cancelled"];

@Component({
  selector: "conclave-task-detail",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, CitationDrawerComponent],
  host: { style: "display: contents" },
  template: `
    @if (details(); as d) {
      <main class="main page-pad">
        <button class="link-btn" type="button" (click)="back.emit()">← Back to {{ d.space.name }}</button>
        <header style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin: 10px 0 6px">
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 12px">
            <h1 style="margin: 0; font-size: 22px; font-weight: 600">{{ title() }}</h1>
            <span class="pill" [class]="phase()">{{ statusLabel() }}</span>
          </div>
          @if (!finished() && d.task.requested_by === me()) {
            <button class="btn" type="button" (click)="stop()">Cancel task</button>
          }
        </header>
        <div class="lbl" style="font-size: 13px">
          Started by {{ d.task.requested_by }} · {{ d.space.name }}
        </div>
        @if (d.prompt) {
          <p style="margin: 10px 0 0; font-size: 14px; color: var(--soft)">“{{ d.prompt }}”</p>
        }

        <div class="detail-grid">
          <section class="card" aria-label="Steps">
            <h2 style="margin: 0 0 8px; font-size: 15px; font-weight: 600">Steps</h2>
            @for (st of steps(); track st.stepId) {
              <div class="step-row" [class.is-failed]="st.status === 'failed'">
                @if (st.status === "done") {
                  <conclave-icon name="check" color="var(--ok)" />
                } @else if (st.status === "running" || st.status === "waiting") {
                  <conclave-icon name="spin" color="var(--brand-accent)" />
                } @else {
                  <conclave-icon name="circle" color="var(--destructive)" />
                }
                <div style="min-width: 0; flex: 1">
                  <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
                    <b>{{ st.label || formatTool(st.tool) }}</b>
                    <span class="lbl">{{ formatTool(st.tool) }}</span>
                    @if (st.status === "failed") {
                      <span class="step-badge-err">Failed</span>
                    }
                  </div>
                  @if (st.argsPreview) {
                    <div class="lbl" style="margin-top: 2px; word-break: break-word">{{ st.argsPreview }}</div>
                  }
                  @if (st.error) {
                    <pre class="step-log-box step-log-err" style="margin-top: 6px; white-space: pre-wrap">{{ st.error }}</pre>
                  } @else if (st.detail) {
                    <div class="step-log-box" style="margin-top: 5px">{{ st.detail }}</div>
                  }
                </div>
              </div>
            } @empty {
              <div class="step-row">
                <conclave-icon [name]="finished() ? 'check' : 'spin'" [color]="finished() ? 'var(--ok)' : 'var(--brand-accent)'" />
                <div><b>Plan and answer</b><div class="lbl">Model call</div></div>
              </div>
            }

            <div style="border-top: 1px solid var(--line); padding-top: 12px; margin-top: 8px">
              @for (s of steers(); track s.steerId) {
                <div class="steer-note">
                  <b>{{ s.author }}:</b> {{ s.text }}
                  <div class="lbl" style="margin-top: 2px">{{ s.applied ? "Applied" : "Steer queued · joins after the current tool round" }}</div>
                </div>
              }
              @if (!finished()) {
                <form class="steer-form" (submit)="sendSteer($event)">
                  <label class="sr-only" for="st">Steer this task</label>
                  <input id="st" [value]="steerText()" (input)="steerText.set($any($event.target).value)" placeholder="Steer this task" />
                  <button class="btn" type="submit" [disabled]="!steerText().trim()">Send</button>
                </form>
              }
              @if (steerError()) {
                <p class="error">{{ steerError() }}</p>
              }
            </div>
          </section>

          <section class="card" aria-label="Outputs and sources">
            <h2 style="margin: 0 0 10px; font-size: 15px; font-weight: 600">Outputs &amp; sources</h2>
            <div style="font-size: 13px; font-weight: 500; margin-bottom: 6px">Exported files</div>
            @if (d.artifacts.length) {
              <ul class="file-list">
                @for (f of d.artifacts; track f.artifact_id) {
                  <li class="mono">
                    <span>{{ f.name }}</span>
                    <button class="btn small" type="button" (click)="download(f)">Download</button>
                  </li>
                }
              </ul>
            } @else {
              <div class="empty" style="padding: 4px 0 12px">No files exported by this task yet.</div>
            }

            @if (groupedSources().length) {
              <div style="font-size: 13px; font-weight: 500; margin: 12px 0 6px">Sources read (click to verify)</div>
              <div class="chips">
                @for (grp of groupedSources(); track grp.key) {
                  <button class="chip" type="button"
                    (click)="inspectingCitation.set({ source: grp.items[0]!, allSources: grp.items, label: grp.label, artifactId: grp.artifactId, taskId: d.task.task_id })">
                    ✓ {{ grp.label }} <span class="lbl">· {{ grp.badge }}</span>
                  </button>
                }
              </div>
            }

            @if (phase() !== "failed" && phase() !== "cancelled") {
              <div class="safe-note">
                Everything in this task and sandbox came from sources everyone in the space can read, so its outputs can post here.
              </div>
            }
          </section>
        </div>

        <details class="card mobile-only" style="margin-top: 14px">
          <summary style="cursor: pointer; font-weight: 600; font-size: 13.5px">About this task</summary>
          <dl class="facts" style="margin-top: 10px">
            <div><dt class="lbl">Requested by</dt><dd>{{ d.task.requested_by }}</dd></div>
            <div><dt class="lbl">Audience</dt><dd>{{ d.participants.join(", ") || d.space.name }} (epoch {{ d.task.epoch }})</dd></div>
            <div><dt class="lbl">Agents</dt><dd>{{ roles().join(", ") || d.task.agent_role }}</dd></div>
            <div><dt class="lbl">Tools allowed</dt><dd class="mono" style="line-height: 1.6">{{ d.task.scope.join("\n") }}</dd></div>
            <div><dt class="lbl">Credentials</dt><dd>Minted per call (5 min), never shown to agents</dd></div>
          </dl>
        </details>
      </main>

      @if (inspectingCitation(); as cit) {
        <conclave-citation-drawer [target]="cit" (closed)="inspectingCitation.set(undefined)" />
      } @else {
        <aside class="aside" aria-label="About this task">
          <h2>About this task</h2>
          <dl class="facts">
            <div><dt class="lbl">Requested by</dt><dd>{{ d.task.requested_by }}</dd></div>
            <div><dt class="lbl">Audience</dt><dd>{{ d.participants.join(", ") || d.space.name }} (epoch {{ d.task.epoch }})</dd></div>
            <div><dt class="lbl">Agents</dt><dd>{{ roles().join(", ") }}</dd></div>
            <div><dt class="lbl">Tools allowed</dt><dd class="mono" style="line-height: 1.6">{{ d.task.scope.join("\n") }}</dd></div>
            <div><dt class="lbl">Credentials</dt><dd>Minted per call (5 min), never shown to agents</dd></div>
            <div><dt class="lbl">Delivery</dt><dd>Checked against the room again when results post</dd></div>
          </dl>
        </aside>
      }
    } @else if (loadError()) {
      <main class="main" style="padding: 28px">
        <button class="link-btn" type="button" (click)="back.emit()">← Back</button>
        <div class="alert-box" style="margin-top: 16px">{{ loadError() }}</div>
      </main>
    } @else {
      <main class="main"><div class="welcome">Loading task…</div></main>
    }
  `,
})
export class TaskDetailComponent {
  readonly taskId = input.required<string>();
  readonly me = input.required<string>();
  readonly back = output<void>();

  protected readonly details = signal<TaskDetails | undefined>(undefined);
  protected readonly loadError = signal<string | undefined>(undefined);
  protected readonly steerText = signal("");
  protected readonly steerError = signal<string | undefined>(undefined);
  protected readonly inspectingCitation = signal<CitationTarget | undefined>(
    undefined,
  );
  protected readonly formatTool = humanToolName;
  protected readonly groupedSources = computed<GroupedCitation[]>(() =>
    groupCitations(this.details()?.sources ?? [], this.details()?.artifacts ?? []),
  );

  protected readonly phase = computed(
    () =>
      this.details()?.workflow?.phase ??
      this.details()?.task.status ??
      "running",
  );
  protected readonly finished = computed(() => FINISHED.includes(this.phase()));
  protected readonly steps = computed(
    () => this.details()?.workflow?.steps ?? [],
  );
  protected readonly steers = computed(
    () => this.details()?.workflow?.steers ?? [],
  );
  protected readonly roles = computed(() => [
    ...new Set((this.details()?.children ?? []).map((c) => c.agent_role)),
  ]);
  protected readonly title = computed(() => {
    const role = this.details()?.task.agent_role ?? "lead";
    return `${role[0]!.toUpperCase()}${role.slice(1)} agent task`;
  });
  protected readonly statusLabel = computed(() => {
    const p = this.phase();
    const n = this.steps().length;
    if (p === "running")
      return n ? `Running · ${n} step${n === 1 ? "" : "s"}` : "Running";
    if (p === "asleep") return "Waiting for approval";
    if (p === "done") return "Finished";
    if (p === "cancelled") return "Cancelled";
    return p;
  });

  constructor() {
    effect((onCleanup) => {
      const id = this.taskId();
      this.loadError.set(undefined);
      let stop = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = async () => {
        try {
          const d = await api.taskDetails(id);
          if (stop) return;
          this.details.set(d);
          this.loadError.set(undefined);
          const p = d.workflow?.phase ?? d.task.status;
          if (!FINISHED.includes(p)) timer = setTimeout(tick, 2000);
        } catch (err) {
          if (stop) return;
          const fatal = err instanceof ApiError && (err.status === 403 || err.status === 404);
          if (!fatal && this.details()) {
            // Keep polling across transient network / 5xx blips once initial details loaded.
            timer = setTimeout(tick, 4000);
            return;
          }
          this.loadError.set((err as Error).message || "Could not load task.");
        }
      };
      void tick();
      onCleanup(() => {
        stop = true;
        clearTimeout(timer);
      });
    });
  }

  protected async sendSteer(e: Event) {
    e.preventDefault();
    const text = this.steerText().trim();
    if (!text) return;
    this.steerError.set(undefined);
    try {
      await api.steerRun(this.taskId(), text);
      this.steerText.set("");
      this.details.set(await api.taskDetails(this.taskId()));
    } catch (err) {
      this.steerError.set((err as Error).message);
    }
  }

  protected async stop() {
    await api.cancelRun(this.taskId());
    this.details.set(await api.taskDetails(this.taskId()));
  }

  protected download(f: Artifact) {
    void api.download(f).catch(() => undefined);
  }
}
