import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
} from "@angular/core";

import {
  api,
  type Division,
  type Playbook,
  type PlaybookRun,
  type ScheduleStatus,
  type Space,
} from "../api";
import type { DiffRequest } from "../diff-drawer";
import { IconComponent, dateTime } from "../ui";

@Component({
  selector: "conclave-admin-playbooks-tab",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: { style: "display: contents" },
  template: `
    @if (canCreatePlaybook()) {
      <section class="card" style="display: flex; flex-direction: column; gap: 12px">
        <h2 style="margin: 0; font-size: 16px; font-weight: 600">Create desk playbook / scheduled brief</h2>
        <div class="form-grid-4">
          <label class="field">
            Slug
            <input [value]="pbSlug()" (input)="pbSlug.set($any($event.target).value)" placeholder="morning-brief" />
          </label>
          <label class="field">
            Display name
            <input [value]="pbName()" (input)="pbName.set($any($event.target).value)" placeholder="Morning Brief" />
          </label>
          <label class="field">
            Division scope
            <select class="field-select" [value]="pbDiv()" (change)="onPbDivChange($any($event.target).value)">
              @if (isPlatform()) { <option value="" [selected]="pbDiv() === ''">Firmwide</option> }
              @for (d of playbookDivisions(); track d.division_id) {
                <option [value]="d.division_id" [selected]="pbDiv() === d.division_id">{{ d.display_name }}</option>
              }
            </select>
          </label>
          <label class="field">
            Target space
            <select class="field-select" [value]="pbSpace()" (change)="pbSpace.set($any($event.target).value)">
              <option value="" [selected]="pbSpace() === ''">Any space (manual only)</option>
              @for (s of pbSpaces(); track s.space_id) {
                <option [value]="s.space_id" [selected]="pbSpace() === s.space_id">{{ s.name }}</option>
              }
            </select>
          </label>
        </div>
        <label class="field">
          Prompt template (use {{ '{' }}input{{ '}' }} for user parameters)
          <textarea rows="3" class="field-area" [value]="pbPrompt()" (input)="pbPrompt.set($any($event.target).value)"
            placeholder="Summarize exposure to {input} and cite every source."></textarea>
        </label>
        <div style="display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end">
          <label class="field" style="flex: 1; min-width: 160px">
            Cron schedule (optional)
            <input [value]="pbCron()" (input)="pbCron.set($any($event.target).value)" placeholder="0 7 * * 1-5" />
          </label>
          <label class="field" style="min-width: 150px">
            Timezone
            <select class="field-select" [value]="pbTimezone()" (change)="pbTimezone.set($any($event.target).value)">
              <option value="America/New_York" [selected]="pbTimezone() === 'America/New_York'">America/New_York</option>
              <option value="Europe/London" [selected]="pbTimezone() === 'Europe/London'">Europe/London</option>
              <option value="UTC" [selected]="pbTimezone() === 'UTC'">UTC</option>
              <option value="Asia/Tokyo" [selected]="pbTimezone() === 'Asia/Tokyo'">Asia/Tokyo</option>
            </select>
          </label>
          <label class="field" style="width: 130px">
            Diff alert (%)
            <input type="number" min="0" max="100" step="0.5" [value]="pbThreshold()" (input)="setThreshold($any($event.target).value)" />
          </label>
          <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; min-height: 40px">
            <input type="checkbox" [checked]="pbReview()" (change)="pbReview.set($any($event.target).checked)" />
            Mandatory Reviewer pass
          </label>
          <button class="btn primary small" type="button" [disabled]="!pbSlug().trim() || !pbName().trim() || !pbPrompt().trim()" (click)="savePlaybook()">
            Save playbook
          </button>
        </div>
      </section>
    }

    @for (pb of playbooks(); track pb.playbook_id) {
      @let sc = scheduleFor(pb);
      <article class="card" style="display: flex; flex-direction: column; gap: 10px">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px">
          <div style="flex: 1; min-width: 0">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <b>/{{ pb.slug }}</b> — {{ pb.name }}
              <span class="lbl">v{{ pb.version }}</span>
              @if (pb.schedule_cron) {
                <span class="pill" [class.done]="pb.schedule_enabled">
                  {{ pb.schedule_cron }} ({{ pb.schedule_timezone || "America/New_York" }}) · {{ pb.schedule_enabled ? "Temporal scheduled" : "paused" }}
                </span>
              }
              <span class="lbl">diff ≥ {{ pb.diff_threshold_pct ?? 5 }}%</span>
            </div>
            <div class="lbl" style="margin-top: 4px">{{ pb.description || pb.prompt_template }}</div>
            @if (sc) {
              <div class="lbl" style="margin-top: 4px">
                Temporal Schedule <span class="mono">{{ sc.schedule_id }}</span>
                @if (sc.next_run_at && !sc.paused) { · next run {{ whenDate(sc.next_run_at, pb.schedule_timezone) }} }
                · runs taken: {{ sc.num_actions }}
              </div>
            }
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 8px">
            <button class="btn small" type="button" (click)="toggleRuns(pb)">
              {{ openRunsFor() === pb.playbook_id ? "Hide diffs" : "Runs & diffs" }}
            </button>
            @if (pb.schedule_cron && canManagePlaybook(pb)) {
              <button class="btn small" type="button" (click)="toggleSchedule(pb)">
                {{ pb.schedule_enabled ? "Pause schedule" : "Enable schedule" }}
              </button>
              @if (pb.schedule_enabled) {
                <button class="btn small" type="button" (click)="triggerSchedule(pb)">Trigger scheduled</button>
              }
            }
            <button class="btn primary small" type="button" (click)="runPlaybookNow(pb)">Run now</button>
          </div>
        </div>
        @if (openRunsFor() === pb.playbook_id) {
          <div style="border-top: 1px solid var(--line); padding-top: 10px; display: flex; flex-direction: column; gap: 8px">
            @for (r of runsForSelected(); track r.run_id) {
              <div class="person-row" style="align-items: flex-start; flex-direction: column; gap: 4px">
                <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; width: 100%">
                  <span class="pill" [class.done]="r.material_change">
                    {{ r.material_change ? "Material change" : "No material change" }}
                  </span>
                  <span class="pill">{{ r.trigger_kind }}</span>
                  <span class="lbl">{{ r.status }} · {{ whenDate(r.completed_at || r.started_at) }}</span>
                  <span class="mono" style="font-size: 12px">{{ r.triggered_by }}</span>
                  @if (r.previous_run_id) {
                    <button class="btn small" type="button" style="margin-left: auto"
                      (click)="compareRuns.emit({ kind: 'playbook_runs', playbookId: pb.playbook_id, leftRunId: r.previous_run_id!, rightRunId: r.run_id })">
                      <conclave-icon name="compare" [size]="12" />Compare with prior
                    </button>
                  }
                </div>
                @if (r.diff_summary?.reasons?.length) {
                  <div class="lbl">{{ r.diff_summary.reasons!.join(" · ") }}</div>
                }
              </div>
            } @empty {
              <div class="lbl">No recorded runs yet.</div>
            }
          </div>
        }
      </article>
    } @empty {
      <div class="card empty">No playbooks configured yet.</div>
    }
  `,
})
export class AdminPlaybooksTabComponent {
  readonly playbooks = input<Playbook[]>([]);
  readonly schedules = input<ScheduleStatus[]>([]);
  readonly divisions = input<Division[]>([]);
  readonly myDivisions = input<Division[]>([]);
  readonly spaces = input<Space[]>([]);
  readonly divisionSpaces = input<Space[]>([]);
  readonly isPlatform = input<boolean>(false);

  readonly reload = output<void>();
  readonly notice = output<string | undefined>();
  readonly error = output<string | undefined>();
  readonly openSpace = output<string>();
  readonly compareRuns = output<DiffRequest>();

  protected readonly whenDate = dateTime;
  protected readonly pbSlug = signal("");
  protected readonly pbName = signal("");
  protected readonly pbDiv = signal("");
  protected readonly pbSpace = signal("");
  protected readonly pbPrompt = signal("");
  protected readonly pbCron = signal("");
  protected readonly pbTimezone = signal("America/New_York");
  protected readonly pbThreshold = signal(5);
  protected readonly pbReview = signal(true);

  protected readonly openRunsFor = signal<string | undefined>(undefined);
  protected readonly runsForSelected = signal<PlaybookRun[]>([]);
  private pbSpaceSeeded = false;

  protected readonly playbookDivisions = computed(() =>
    this.isPlatform() ? this.divisions() : this.myDivisions(),
  );
  protected readonly canCreatePlaybook = computed(
    () => this.isPlatform() || this.myDivisions().length > 0,
  );
  protected readonly pbSpaces = computed(() => {
    const div = this.pbDiv();
    const all = this.divisionSpaces();
    if (!div) return all.filter((s) => !s.division_id);
    return all.filter((s) => !s.division_id || s.division_id === div);
  });

  constructor() {
    // MEDIUM-2: Only enforce a division default for division-only admins (where "Firmwide" is not permitted).
    // For platform_admin (including dual platform + division admins), "" ("Firmwide") is valid and never overwritten!
    effect(() => {
      const mine = this.myDivisions();
      const isPlat = this.isPlatform();
      untracked(() => {
        if (!mine.length) return;
        if (!isPlat && !mine.some((d) => d.division_id === this.pbDiv())) {
          this.pbDiv.set(mine[0]!.division_id);
        }
      });
    });
    // Seed initial target space once without clobbering an explicit "Any space (manual only)" selection.
    effect(() => {
      const pbList = this.pbSpaces();
      untracked(() => {
        if (!this.pbSpaceSeeded && pbList.length) {
          this.pbSpaceSeeded = true;
          if (!this.pbSpace()) this.pbSpace.set(pbList[0]!.space_id);
        } else if (this.pbSpace() && !pbList.some((s) => s.space_id === this.pbSpace())) {
          this.pbSpace.set(pbList[0]?.space_id ?? "");
        }
      });
    });
    // LOW-C: Refresh open runs ONLY when `playbooks()` itself reloads (not on every 5s space poll!).
    effect(() => {
      const pbs = this.playbooks();
      untracked(() => {
        const openId = this.openRunsFor();
        if (!openId) return;
        if (pbs.some((p) => p.playbook_id === openId)) {
          void api
            .playbookRuns(openId)
            .then((runs) => {
              if (this.openRunsFor() === openId) this.runsForSelected.set(runs);
            })
            .catch(() => undefined);
        } else {
          this.openRunsFor.set(undefined);
          this.runsForSelected.set([]);
        }
      });
    });
  }

  protected canManagePlaybook(pb: Playbook): boolean {
    if (this.isPlatform()) return true;
    return Boolean(pb.division_id && this.myDivisions().some((d) => d.division_id === pb.division_id));
  }

  protected onPbDivChange(div: string) {
    this.pbDiv.set(div);
    this.pbSpace.set(this.pbSpaces()[0]?.space_id ?? "");
  }

  protected setThreshold(raw: string) {
    const n = Number(raw);
    this.pbThreshold.set(Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 5);
  }

  protected scheduleFor(pb: Playbook): ScheduleStatus | undefined {
    const sid = pb.division_id
      ? `conclave-playbook:div:${pb.division_id}:${pb.slug}`
      : `conclave-playbook:global:${pb.slug}`;
    return this.schedules().find((s) => s.schedule_id === sid);
  }

  protected async savePlaybook() {
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const steps = [
        { kind: "agent", role: "lead" },
        ...(this.pbReview() ? [{ kind: "review_gate", role: "reviewer" }] : []),
      ];
      const cron = this.pbCron().trim();
      await api.createPlaybook({
        division_id: this.pbDiv() || null,
        space_id: this.pbSpace() || null,
        slug: this.pbSlug().trim().toLowerCase(),
        name: this.pbName().trim(),
        prompt_template: this.pbPrompt().trim(),
        steps,
        schedule_cron: cron || null,
        schedule_timezone: this.pbTimezone(),
        schedule_enabled: Boolean(cron),
        diff_threshold_pct: Math.min(100, Math.max(0, this.pbThreshold())),
      });
      this.pbSlug.set("");
      this.pbName.set("");
      this.pbPrompt.set("");
      this.pbCron.set("");
      this.notice.emit(cron ? "Playbook saved and synced to Temporal Schedule." : "Playbook saved.");
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async triggerSchedule(pb: Playbook) {
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const r = await api.triggerPlaybookSchedule(pb.playbook_id);
      this.notice.emit(
        `Triggered Temporal Schedule ${r.schedule_id} (runs read-only under desk scheduler identity).`,
      );
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async toggleRuns(pb: Playbook) {
    if (this.openRunsFor() === pb.playbook_id) {
      this.openRunsFor.set(undefined);
      this.runsForSelected.set([]);
      return;
    }
    this.error.emit(undefined);
    this.runsForSelected.set([]);
    this.openRunsFor.set(pb.playbook_id);
    try {
      const runs = await api.playbookRuns(pb.playbook_id);
      if (this.openRunsFor() === pb.playbook_id) this.runsForSelected.set(runs);
    } catch (err) {
      if (this.openRunsFor() === pb.playbook_id) this.error.emit((err as Error).message);
    }
  }

  protected async toggleSchedule(pb: Playbook) {
    this.error.emit(undefined);
    try {
      await api.togglePlaybookSchedule(pb.playbook_id, !pb.schedule_enabled);
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async runPlaybookNow(pb: Playbook) {
    this.error.emit(undefined);
    try {
      const target = pb.space_id || this.spaces()[0]?.space_id;
      await api.runPlaybook(pb.playbook_id, target);
      if (target) this.openSpace.emit(target);
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }
}
