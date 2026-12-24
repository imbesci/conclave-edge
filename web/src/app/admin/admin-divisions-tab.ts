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

import { api, type Division, type Space } from "../api";

@Component({
  selector: "conclave-admin-divisions-tab",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: "display: contents" },
  template: `
    @for (d of divisions(); track d.division_id) {
      <article class="card" style="display: flex; flex-direction: column; gap: 10px">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px">
          <div>
            <b>{{ d.display_name }}</b> <span class="mono">({{ d.division_id }})</span>
            <div class="lbl">Owned groups: {{ d.group_ids.join(", ") || "none" }} · concurrency cap: {{ d.max_concurrent_tasks_per_room }}/room</div>
          </div>
          <div style="display: flex; gap: 8px; align-items: center">
            <span class="pill">{{ d.label_mode }}</span>
            @if (canToggleDivisionMode(d)) {
              <button class="btn small" type="button" (click)="toggleDivisionMode(d)">
                Switch to {{ d.label_mode === "per_person" ? "strict" : "per_person" }}
              </button>
            }
          </div>
        </div>
        <div class="lbl">Enabled tool ceiling: <span class="mono">{{ d.enabled_tools.join(", ") || "inherit platform" }}</span></div>
      </article>
    }

    @if (canCreateDivSpace()) {
      <section class="card" style="display: flex; flex-direction: column; gap: 12px">
        <h2 style="margin: 0; font-size: 16px; font-weight: 600">Create division space</h2>
        <div class="form-grid-3">
          <label class="field">
            Division
            <select class="field-select" [value]="newSpDiv()" (change)="newSpDiv.set($any($event.target).value)">
              @for (d of spaceCreatableDivisions(); track d.division_id) {
                <option [value]="d.division_id" [selected]="newSpDiv() === d.division_id">{{ d.display_name }}</option>
              }
            </select>
          </label>
          <label class="field">
            Space name
            <input [value]="newSpName()" (input)="newSpName.set($any($event.target).value)" placeholder="e.g. sector-banks" />
          </label>
          <label class="field">
            Required groups (comma-separated)
            <input [value]="newSpGroups()" (input)="newSpGroups.set($any($event.target).value)" placeholder="credit" />
          </label>
        </div>
        <button class="btn primary small" style="align-self: flex-start" type="button"
          [disabled]="!newSpName().trim() || !newSpGroups().trim()" (click)="createDivSpace()">
          Create division space
        </button>
      </section>
    }

    @if (divisionSpaces().length) {
      <section class="card" style="display: flex; flex-direction: column; gap: 12px">
        <h2 style="margin: 0; font-size: 16px; font-weight: 600">Edit division space admission (dry-run preview)</h2>
        <p class="lbl" style="margin: 0">
          Preview counts of affected members, running tasks, and permitted labels before rotating a division space's epoch.
        </p>
        <div class="form-grid-3">
          <label class="field">
            Division space
            <select class="field-select" [value]="editSpId()" (change)="editSpId.set($any($event.target).value); admPreview.set(undefined)">
              @for (s of divisionSpaces(); track s.space_id) {
                <option [value]="s.space_id" [selected]="editSpId() === s.space_id">{{ s.name }} ({{ s.space_id }})</option>
              }
            </select>
          </label>
          <label class="field">
            Required groups (comma-separated)
            <input [value]="editSpGroups()" (input)="editSpGroups.set($any($event.target).value)" placeholder="credit, research" />
          </label>
          <label class="field">
            Label mode override
            <select class="field-select" [value]="editSpMode()" (change)="editSpMode.set($any($event.target).value)">
              <option value="" [selected]="editSpMode() === ''">Inherit division</option>
              <option value="strict" [selected]="editSpMode() === 'strict'">strict</option>
              @if (isCompliance()) { <option value="per_person" [selected]="editSpMode() === 'per_person'">per_person</option> }
            </select>
          </label>
        </div>
        <div style="display: flex; gap: 8px">
          <button class="btn small" type="button" [disabled]="!editSpId() || !editSpGroups().trim()" (click)="previewSpaceAdmission()">
            Preview impact
          </button>
          <button class="btn primary small" type="button" [disabled]="!editSpId() || !editSpGroups().trim()" (click)="applySpaceAdmission()">
            Apply admission policy
          </button>
        </div>
        @if (admPreview(); as pv) {
          <div class="safe-note" style="margin: 0">
            Current members: <b>{{ pv.current_members }}</b> · would remove: <b>{{ pv.would_remove_count }}</b>
            · running tasks to cancel: <b>{{ pv.running_tasks_to_cancel }}</b>
            · permitted labels: <b>{{ pv.permitted_labels_before }} → {{ pv.permitted_labels_after }}</b>
          </div>
        }
      </section>
    }
  `,
})
export class AdminDivisionsTabComponent {
  readonly divisions = input<Division[]>([]);
  readonly myDivisions = input<Division[]>([]);
  readonly divisionSpaces = input<Space[]>([]);
  readonly isPlatform = input<boolean>(false);
  readonly isCompliance = input<boolean>(false);

  readonly reload = output<void>();
  readonly spacesChanged = output<void>();
  readonly notice = output<string | undefined>();
  readonly error = output<string | undefined>();

  protected readonly newSpDiv = signal("");
  protected readonly newSpName = signal("");
  protected readonly newSpGroups = signal("");
  protected readonly editSpId = signal("");
  protected readonly editSpGroups = signal("");
  protected readonly editSpMode = signal("");
  protected readonly admPreview = signal<
    | {
        current_members: number;
        would_remove_count: number;
        running_tasks_to_cancel: number;
        permitted_labels_before: number;
        permitted_labels_after: number;
      }
    | undefined
  >(undefined);

  protected readonly canCreateDivSpace = computed(
    () => this.isCompliance() || this.myDivisions().length > 0,
  );
  protected readonly spaceCreatableDivisions = computed(() =>
    this.isCompliance() ? this.divisions() : this.myDivisions(),
  );

  constructor() {
    effect(() => {
      const creatable = this.spaceCreatableDivisions();
      const divList = this.divisionSpaces();
      untracked(() => {
        if (creatable.length && !creatable.some((d) => d.division_id === this.newSpDiv())) {
          this.newSpDiv.set(creatable[0]!.division_id);
        }
        if (divList.length && !this.editSpId()) {
          this.editSpId.set(divList[0]!.space_id);
        }
      });
    });
  }

  protected canToggleDivisionMode(d: Division): boolean {
    if (d.label_mode === "strict") return this.isCompliance();
    return (
      this.isCompliance() ||
      this.isPlatform() ||
      this.myDivisions().some((x) => x.division_id === d.division_id)
    );
  }

  protected async toggleDivisionMode(d: Division) {
    this.error.emit(undefined);
    try {
      await api.patchDivision(d.division_id, {
        label_mode: d.label_mode === "per_person" ? "strict" : "per_person",
      });
      this.notice.emit(`Updated ${d.display_name} label mode and rotated inheriting spaces.`);
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async createDivSpace() {
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const groups = this.newSpGroups()
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
      const r = await api.createDivisionSpace(this.newSpDiv(), {
        name: this.newSpName().trim(),
        admission: [groups],
      });
      this.newSpName.set("");
      this.newSpGroups.set("");
      this.notice.emit(`Created division space ${r.space_id}.`);
      this.spacesChanged.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async previewSpaceAdmission() {
    this.error.emit(undefined);
    try {
      const groups = this.editSpGroups()
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
      const body: Record<string, any> = { admission: [groups] };
      if (this.editSpMode()) body["label_mode"] = this.editSpMode();
      this.admPreview.set(await api.previewAdmission(this.editSpId(), body));
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async applySpaceAdmission() {
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const groups = this.editSpGroups()
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
      const body: Record<string, any> = { admission: [groups] };
      if (this.editSpMode()) body["label_mode"] = this.editSpMode();
      const res = await api.updateAdmission(this.editSpId(), body);
      this.admPreview.set(undefined);
      this.notice.emit(
        `Updated admission policy for ${res.space_id} (epoch ${res.epoch}, removed ${res.removed_count}).`,
      );
      this.spacesChanged.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }
}
