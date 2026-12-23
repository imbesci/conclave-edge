import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from "@angular/core";

import { api, getCachedSkills, getCacheEpoch, setCachedSkills, type Person, type Skill, type SkillParam, type Space } from "./api";
import { HlmBadgeDirective, HlmButtonDirective, HlmInputDirective } from "./hlm";
import { IconComponent } from "./ui";

@Component({
  selector: "conclave-skills-view",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmBadgeDirective, HlmButtonDirective, HlmInputDirective, IconComponent],
  host: {
    class: "main",
    style: "overflow-y: auto",
    "(window:keydown.escape)": "onEscape($event)",
  },
  template: `
    <header class="head">
      <div>
        <h1 style="display: flex; align-items: center; gap: 8px">
          <conclave-icon name="wand" color="var(--brand-accent)" [size]="18" />
          Skills &amp; prompt library
        </h1>
        <div class="lbl" style="margin-top: 2px">
          Reusable agent skills (SKILL.md checklists) and typed slash-command templates callable via <code>/slug</code> in any room.
        </div>
      </div>
      <div style="display: flex; gap: 8px; align-items: center">
        <button hlmBtn variant="default" size="sm" type="button" (click)="openCreate()">
          <conclave-icon name="plus" [size]="14" />New skill / template
        </button>
      </div>
    </header>

    <div style="padding: 20px 28px; max-width: 1080px; width: 100%; display: flex; flex-direction: column; gap: 16px">
      <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center">
        <input hlmInput style="max-width: 280px" [value]="search()" (input)="search.set($any($event.target).value)"
          placeholder="Filter by /slug, name, or tag…" aria-label="Search skills" />
        <div class="chips">
          @for (sc of scopeTabs; track sc.id) {
            <button hlmBtn [variant]="scopeFilter() === sc.id ? 'default' : 'outline'" size="sm" type="button"
              (click)="scopeFilter.set(sc.id)">{{ sc.label }}</button>
          }
        </div>
        <div class="chips" style="margin-left: auto">
          @for (kd of kindTabs; track kd.id) {
            <button hlmBtn [variant]="kindFilter() === kd.id ? 'secondary' : 'ghost'" size="sm" type="button"
              (click)="kindFilter.set(kd.id)">{{ kd.label }}</button>
          }
        </div>
      </div>

      @if (error()) {
        <div class="alert-box" role="alert">{{ error() }}</div>
      }

      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px">
        @if (loading() && !skills().length) {
          @for (_ of [1, 2, 3, 4]; track _) {
            <div class="skel-card" aria-hidden="true">
              <div style="display: flex; gap: 6px">
                <span class="skel" style="height: 18px; width: 92px"></span>
                <span class="skel" style="height: 18px; width: 52px"></span>
              </div>
              <span class="skel" style="height: 15px; width: 65%"></span>
              <span class="skel" style="height: 12px; width: 92%"></span>
              <span class="skel" style="height: 12px; width: 76%"></span>
            </div>
          }
        } @else {
        @for (sk of filtered(); track sk.skill_id) {
          <article class="card" style="display: flex; flex-direction: column; gap: 10px" [style.opacity]="sk.enabled ? 1 : 0.72">
            <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px">
              <div style="min-width: 0">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap">
                  <code class="md-inline-code" style="font-weight: 600">/{{ sk.slug }}</code>
                  <span hlmBadge [variant]="sk.kind === 'skill' ? 'accent' : 'secondary'">
                    {{ sk.kind === "skill" ? "Skill" : "Template" }}
                  </span>
                  <span hlmBadge variant="outline">{{ sk.scope === "division" ? ("div:" + sk.division_id) : sk.scope }}</span>
                  @if (!sk.enabled) {
                    <span hlmBadge variant="warning">Disabled</span>
                  }
                </div>
                <h2 style="margin: 6px 0 0; font-size: 15px; font-weight: 600">{{ sk.name }}</h2>
              </div>
              <span class="lbl" style="white-space: nowrap">&#64;{{ sk.preferred_role }}</span>
            </div>

            @if (sk.description) {
              <p style="margin: 0; font-size: 13px; color: var(--soft); line-height: 1.5">{{ sk.description }}</p>
            }

            @if (sk.parameters.length) {
              <div class="chips">
                @for (p of sk.parameters; track p.name) {
                  <span class="chip" style="cursor: default; font-size: 11px">
                    {{ p.label || p.name }}{{ p.required ? " *" : "" }}
                  </span>
                }
              </div>
            }

            <details class="thinking-box" style="margin-top: 2px">
              <summary>Instructions preview</summary>
              <div class="thinking-body mono" style="font-size: 12px">{{ sk.instructions }}</div>
            </details>

            <div class="foot" style="margin-top: auto">
              @if (sk.enabled) {
                <button hlmBtn variant="default" size="sm" type="button" (click)="openRunner(sk)">
                  Run /{{ sk.slug }}
                </button>
              } @else {
                <span class="lbl">Disabled</span>
              }
              <div style="display: flex; gap: 6px; align-items: center">
                @if (sk.can_manage) {
                  <button hlmBtn variant="outline" size="sm" type="button" (click)="openEdit(sk)">Edit</button>
                  @if (confirmDeleteId() === sk.skill_id) {
                    <button hlmBtn variant="destructive" size="sm" type="button" (click)="remove(sk)">Confirm</button>
                    <button hlmBtn variant="ghost" size="sm" type="button" (click)="confirmDeleteId.set(undefined)">Cancel</button>
                  } @else {
                    <button hlmBtn variant="ghost" size="sm" type="button" (click)="confirmDeleteId.set(sk.skill_id)">Delete</button>
                  }
                }
              </div>
            </div>
          </article>
        } @empty {
          <div class="card empty">No matching skills or templates.</div>
        }
        }
      </div>
    </div>

    @if (editing()) {
      <div class="overlay" role="dialog" aria-modal="true" aria-label="Skill editor" (click)="closeModals()">
        <form #editModalEl class="dialog" tabindex="-1" style="max-width: 620px; max-height: 90vh; overflow-y: auto"
          (click)="$event.stopPropagation()" (submit)="save($event)">
          <h2>{{ editingId() ? "Edit skill" : "Create skill / prompt template" }}</h2>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px">
            <label class="field">
              Slash command slug
              <input [disabled]="!!editingId()" [value]="formSlug()" (input)="formSlug.set($any($event.target).value)"
                placeholder="e.g. lbo-check" required />
            </label>
            <label class="field">
              Display name
              <input [value]="formName()" (input)="formName.set($any($event.target).value)"
                placeholder="e.g. LBO Debt Capacity Check" required />
            </label>
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px">
            <label class="field">
              Type
              <select class="field-select" (change)="formKind.set($any($event.target).value)">
                <option value="skill" [selected]="formKind() === 'skill'">Agent Skill (SKILL.md)</option>
                <option value="template" [selected]="formKind() === 'template'">Prompt Template</option>
              </select>
            </label>
            <label class="field">
              Scope
              <select class="field-select" [disabled]="!!editingId()" (change)="formScope.set($any($event.target).value)">
                <option value="personal" [selected]="formScope() === 'personal'">Personal (private)</option>
                @if (availableDivisions().length || formScope() === "division") {
                  <option value="division" [selected]="formScope() === 'division'">Division</option>
                }
                @if (isPlatformAdmin() || formScope() === "global") {
                  <option value="global" [selected]="formScope() === 'global'">Global (firmwide)</option>
                }
              </select>
            </label>
            <label class="field">
              Preferred agent
              <select class="field-select" (change)="formRole.set($any($event.target).value)">
                <option value="lead" [selected]="formRole() === 'lead'">&#64;lead</option>
                <option value="analyst" [selected]="formRole() === 'analyst'">&#64;analyst</option>
                <option value="researcher" [selected]="formRole() === 'researcher'">&#64;researcher</option>
                <option value="reviewer" [selected]="formRole() === 'reviewer'">&#64;reviewer</option>
              </select>
            </label>
          </div>
          @if (formScope() === "division" && !editingId()) {
            <label class="field">
              Division
              <select class="field-select" (change)="formDivision.set($any($event.target).value)">
                @for (d of availableDivisions(); track d) {
                  <option [value]="d" [selected]="d === formDivision()">{{ d }}</option>
                }
              </select>
            </label>
          }
          <label class="field">
            Short description
            <input [value]="formDesc()" (input)="formDesc.set($any($event.target).value)"
              placeholder="When should teammates or agents invoke this skill?" />
          </label>
          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px">
              <span class="field" style="gap: 0">Typed parameters (use <code>{{ paramHint }}</code> in instructions)</span>
              <button hlmBtn variant="outline" size="sm" type="button" (click)="addParam()">+ Parameter</button>
            </div>
            @for (p of formParams(); track $index) {
              <div style="display: grid; grid-template-columns: 1fr 1.1fr 0.8fr 0.9fr auto auto; gap: 6px; align-items: center; margin-bottom: 6px">
                <input hlmInput style="height: 32px; font-size: 12px" placeholder="name" [value]="p.name"
                  (input)="patchParam($index, { name: $any($event.target).value })" />
                <input hlmInput style="height: 32px; font-size: 12px" placeholder="Label" [value]="p.label"
                  (input)="patchParam($index, { label: $any($event.target).value })" />
                <select class="field-select" style="height: 32px; font-size: 12px"
                  (change)="patchParam($index, { type: $any($event.target).value })">
                  <option value="text" [selected]="(p.type || 'text') === 'text'">text</option>
                  <option value="number" [selected]="p.type === 'number'">number</option>
                  <option value="select" [selected]="p.type === 'select'">select</option>
                </select>
                @if (p.type === "select") {
                  <input hlmInput style="height: 32px; font-size: 12px" placeholder="opt1, opt2"
                    [value]="(p.options || []).join(', ')"
                    (input)="patchParamOptions($index, $any($event.target).value)" />
                } @else {
                  <input hlmInput style="height: 32px; font-size: 12px" placeholder="Default" [value]="p.default || ''"
                    (input)="patchParam($index, { default: $any($event.target).value })" />
                }
                <label style="display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--soft)">
                  <input type="checkbox" [checked]="!!p.required"
                    (change)="patchParam($index, { required: $any($event.target).checked })" />Req
                </label>
                <button hlmBtn variant="ghost" size="sm" type="button" aria-label="Remove parameter" (click)="removeParam($index)">×</button>
              </div>
            }
          </div>
          <label class="field">
            Skill instructions / prompt template (Markdown)
            <textarea class="field-area mono" rows="8" [value]="formInstructions()"
              (input)="formInstructions.set($any($event.target).value)"
              [placeholder]="instructionsPlaceholder" required></textarea>
          </label>
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px">
            <label class="field" style="flex: 1">
              Tags (comma-separated)
              <input [value]="formTags()" (input)="formTags.set($any($event.target).value)" placeholder="credit, memo, risk" />
            </label>
            @if (editingId()) {
              <label style="display: inline-flex; align-items: center; gap: 6px; font-size: 13px; margin-top: 18px">
                <input type="checkbox" [checked]="formEnabled()" (change)="formEnabled.set($any($event.target).checked)" />
                Enabled
              </label>
            }
          </div>
          @if (formError()) {
            <p class="error">{{ formError() }}</p>
          }
          <div class="actions">
            <button hlmBtn variant="outline" type="button" (click)="closeModals()">Cancel</button>
            <button hlmBtn variant="default" type="submit" [disabled]="saving()">{{ saving() ? "Saving…" : "Save" }}</button>
          </div>
        </form>
      </div>
    }

    @if (running(); as sk) {
      <div class="overlay" role="dialog" aria-modal="true" aria-label="Run skill" (click)="closeModals()">
        <form #runModalEl class="dialog" tabindex="-1" style="max-width: 500px" (click)="$event.stopPropagation()" (submit)="executeSkill($event, sk)">
          <h2>Run /{{ sk.slug }} — {{ sk.name }}</h2>
          <label class="field">
            Target space
            <select class="field-select" (change)="runSpaceId.set($any($event.target).value)">
              @for (sp of runnableSpaces(); track sp.space_id) {
                <option [value]="sp.space_id" [selected]="sp.space_id === runSpaceId()">
                  {{ sp.kind === "personal" ? "My workspace" : (sp.kind === "division" ? "# " + sp.name : sp.name) }}
                </option>
              }
            </select>
          </label>
          @if (!runnableSpaces().length) {
            <p class="error">Join a matching room for this {{ sk.scope }} skill before running it.</p>
          }
          @for (p of sk.parameters; track p.name) {
            <label class="field">
              {{ p.label || p.name }}{{ p.required ? " *" : "" }}
              @if (p.type === "select" && (p.options?.length ?? 0) > 0) {
                <select class="field-select" [required]="!!p.required"
                  (change)="setRunVal(p.name, $any($event.target).value)">
                  @if (!p.required) {
                    <option value="" [selected]="!(runValues()[p.name])">—</option>
                  }
                  @for (opt of p.options!; track opt) {
                    <option [value]="opt" [selected]="opt === (runValues()[p.name] ?? '')">{{ opt }}</option>
                  }
                </select>
              } @else {
                <input [type]="p.type === 'number' ? 'number' : 'text'" [attr.step]="p.type === 'number' ? 'any' : null"
                  [value]="runValues()[p.name] ?? ''"
                  (input)="setRunVal(p.name, $any($event.target).value)"
                  [placeholder]="p.placeholder || p.default || ''"
                  [required]="!!p.required" />
              }
            </label>
          }
          <label class="field">
            Extra instructions (optional)
            <textarea class="field-area" rows="2" [value]="runNote()"
              (input)="runNote.set($any($event.target).value)" placeholder="Any extra focus or constraints…"></textarea>
          </label>
          @if (runError()) {
            <p class="error">{{ runError() }}</p>
          }
          <div class="actions">
            <button hlmBtn variant="outline" type="button" (click)="closeModals()">Cancel</button>
            <button hlmBtn variant="default" type="submit" [disabled]="runBusy() || !runSpaceId()">{{ runBusy() ? "Starting…" : "Run in room" }}</button>
          </div>
        </form>
      </div>
    }
  `,
})
export class SkillsViewComponent {
  readonly me = input.required<Person>();
  readonly spaces = input<Space[]>([]);
  readonly openSpace = output<string>();

  protected readonly paramHint = "{{name}}";
  protected readonly instructionsPlaceholder =
    "# Skill procedure\n1. Pull exposure for {{issuer}}\n2. Present a Markdown table with citations.";
  protected readonly skills = signal<Skill[]>(getCachedSkills() ?? []);
  protected readonly loading = signal(!getCachedSkills());
  protected readonly search = signal("");
  protected readonly scopeFilter = signal<"all" | "global" | "division" | "personal">("all");
  protected readonly kindFilter = signal<"all" | "skill" | "template">("all");
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly confirmDeleteId = signal<string | undefined>(undefined);

  protected readonly scopeTabs = [
    { id: "all" as const, label: "All" },
    { id: "global" as const, label: "Global" },
    { id: "division" as const, label: "Division" },
    { id: "personal" as const, label: "Personal" },
  ];
  protected readonly kindTabs = [
    { id: "all" as const, label: "All types" },
    { id: "skill" as const, label: "Skills" },
    { id: "template" as const, label: "Templates" },
  ];

  protected readonly memberSpaces = computed(() => this.spaces().filter((s) => s.member));
  protected readonly runnableSpaces = computed(() => {
    const sk = this.running();
    const mine = this.memberSpaces();
    if (!sk) return mine;
    if (sk.scope === "division") {
      return mine.filter((s) => s.kind === "division" && s.division_id === sk.division_id);
    }
    if (sk.scope === "personal") {
      return mine.filter((s) => s.kind === "personal");
    }
    return mine;
  });
  protected readonly isPlatformAdmin = computed(() =>
    (this.me().roles ?? []).some((r) => r.role === "platform_admin"),
  );
  protected readonly availableDivisions = computed(() => {
    const divs = new Set<string>();
    for (const s of this.spaces()) {
      if (s.kind === "division" && s.division_id) divs.add(s.division_id);
    }
    for (const r of this.me().roles ?? []) {
      if (r.role === "division_admin" && r.scope_id && r.scope_id !== "*") divs.add(r.scope_id);
    }
    return [...divs].sort();
  });

  protected readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const sc = this.scopeFilter();
    const kd = this.kindFilter();
    return this.skills().filter((s) => {
      if (sc !== "all" && s.scope !== sc) return false;
      if (kd !== "all" && s.kind !== kd) return false;
      if (!q) return true;
      return (
        s.slug.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  });

  // Editor modal state
  protected readonly editing = signal(false);
  protected readonly editingId = signal<string | undefined>(undefined);
  protected readonly formSlug = signal("");
  protected readonly formName = signal("");
  protected readonly formKind = signal<"skill" | "template">("skill");
  protected readonly formScope = signal<"personal" | "division" | "global">("personal");
  protected readonly formDivision = signal("");
  protected readonly formRole = signal<"lead" | "analyst" | "researcher" | "reviewer">("lead");
  protected readonly formDesc = signal("");
  protected readonly formInstructions = signal("");
  protected readonly formTags = signal("");
  protected readonly formEnabled = signal(true);
  protected readonly formParams = signal<SkillParam[]>([]);
  protected readonly formError = signal<string | undefined>(undefined);
  protected readonly saving = signal(false);

  // Runner modal state
  protected readonly running = signal<Skill | undefined>(undefined);
  protected readonly runSpaceId = signal("");
  protected readonly runValues = signal<Record<string, string>>({});
  protected readonly runNote = signal("");
  protected readonly runError = signal<string | undefined>(undefined);
  protected readonly runBusy = signal(false);

  private readonly editModalEl = viewChild<ElementRef<HTMLElement>>("editModalEl");
  private readonly runModalEl = viewChild<ElementRef<HTMLElement>>("runModalEl");
  private prevFocus: HTMLElement | null = null;

  constructor() {
    effect(() => {
      void this.me();
      void this.load();
    });
  }

  protected onEscape(e: Event) {
    if (this.editing() || this.running()) {
      e.preventDefault();
      e.stopPropagation();
      this.closeModals();
    }
  }

  protected closeModals() {
    this.editing.set(false);
    this.running.set(undefined);
    const prev = this.prevFocus;
    this.prevFocus = null;
    prev?.focus?.();
  }

  protected async load() {
    const ep = getCacheEpoch();
    this.error.set(undefined);
    try {
      const list = await api.skills(undefined, true);
      if (ep !== getCacheEpoch()) return;
      this.skills.set(list);
      setCachedSkills(list, ep);
    } catch (err) {
      if (ep === getCacheEpoch()) this.error.set((err as Error).message);
    } finally {
      if (ep === getCacheEpoch()) this.loading.set(false);
    }
  }

  protected openCreate() {
    this.prevFocus = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    this.editingId.set(undefined);
    this.formSlug.set("");
    this.formName.set("");
    this.formKind.set("skill");
    this.formScope.set("personal");
    this.formDivision.set(this.availableDivisions()[0] ?? "");
    this.formRole.set("lead");
    this.formDesc.set("");
    this.formInstructions.set("");
    this.formTags.set("");
    this.formEnabled.set(true);
    this.formParams.set([
      {
        name: "issuer",
        label: "Issuer / Subject",
        type: "text",
        required: true,
        placeholder: "e.g. Northwind",
        default: "",
        options: [],
      },
    ]);
    this.formError.set(undefined);
    this.editing.set(true);
    setTimeout(() => this.editModalEl()?.nativeElement.focus());
  }

  protected openEdit(sk: Skill) {
    this.prevFocus = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    this.editingId.set(sk.skill_id);
    this.formSlug.set(sk.slug);
    this.formName.set(sk.name);
    this.formKind.set(sk.kind);
    this.formScope.set(sk.scope);
    this.formDivision.set(sk.division_id ?? "");
    this.formRole.set(sk.preferred_role);
    this.formDesc.set(sk.description);
    this.formInstructions.set(sk.instructions);
    this.formTags.set(sk.tags.join(", "));
    this.formEnabled.set(sk.enabled);
    this.formParams.set((sk.parameters ?? []).map((p) => ({ ...p, options: [...(p.options ?? [])] })));
    this.formError.set(undefined);
    this.editing.set(true);
    setTimeout(() => this.editModalEl()?.nativeElement.focus());
  }

  protected addParam() {
    this.formParams.update((list) => [
      ...list,
      { name: "", label: "", type: "text", required: false, placeholder: "", default: "", options: [] },
    ]);
  }

  protected patchParam(idx: number, patch: Partial<SkillParam>) {
    this.formParams.update((list) => list.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  }

  protected patchParamOptions(idx: number, raw: string) {
    const opts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    this.patchParam(idx, { options: opts });
  }

  protected removeParam(idx: number) {
    this.formParams.update((list) => list.filter((_, i) => i !== idx));
  }

  protected async save(e: Event) {
    e.preventDefault();
    this.saving.set(true);
    this.formError.set(undefined);
    const params = this.formParams()
      .map((p) => ({
        name: p.name.trim(),
        label: (p.label || p.name).trim(),
        type: p.type || "text",
        required: !!p.required,
        placeholder: (p.placeholder || "").trim(),
        default: (p.default || "").trim(),
        options: (p.options ?? []).map((o) => o.trim()).filter(Boolean),
      }))
      .filter((p) => p.name);
    const tags = this.formTags()
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      const id = this.editingId();
      if (id) {
        await api.patchSkill(id, {
          name: this.formName().trim(),
          kind: this.formKind(),
          description: this.formDesc().trim(),
          instructions: this.formInstructions().trim(),
          preferred_role: this.formRole(),
          parameters: params,
          tags,
          enabled: this.formEnabled(),
        });
      } else {
        await api.createSkill({
          slug: this.formSlug().trim().toLowerCase().replace(/^\/+/, ""),
          scope: this.formScope(),
          division_id: this.formScope() === "division" ? this.formDivision() : null,
          kind: this.formKind(),
          name: this.formName().trim(),
          description: this.formDesc().trim(),
          instructions: this.formInstructions().trim(),
          preferred_role: this.formRole(),
          parameters: params,
          tags,
        });
      }
      this.closeModals();
      await this.load();
    } catch (err) {
      this.formError.set((err as Error).message);
    } finally {
      this.saving.set(false);
    }
  }

  protected async remove(sk: Skill) {
    this.error.set(undefined);
    this.confirmDeleteId.set(undefined);
    try {
      await api.deleteSkill(sk.skill_id);
      await this.load();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected openRunner(sk: Skill) {
    if (!sk.enabled) return;
    this.prevFocus = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    this.running.set(sk);
    const eligible = this.runnableSpaces();
    const preferred =
      sk.scope === "division"
        ? eligible.find((s) => s.division_id === sk.division_id)?.space_id
        : eligible.find((s) => s.kind === "personal")?.space_id;
    this.runSpaceId.set(preferred ?? eligible[0]?.space_id ?? "");
    const defaults: Record<string, string> = {};
    for (const p of sk.parameters ?? []) {
      defaults[p.name] = p.default || (p.type === "select" && p.required && p.options?.length ? p.options[0]! : "");
    }
    this.runValues.set(defaults);
    this.runNote.set("");
    this.runError.set(undefined);
    setTimeout(() => this.runModalEl()?.nativeElement.focus());
  }

  protected setRunVal(key: string, val: string) {
    this.runValues.update((m) => ({ ...m, [key]: val }));
  }

  protected async executeSkill(e: Event, sk: Skill) {
    e.preventDefault();
    const sid = this.runSpaceId();
    if (!sid) return;
    this.runBusy.set(true);
    this.runError.set(undefined);
    try {
      await api.runSkill(sk.skill_id, {
        space_id: sid,
        values: this.runValues(),
        extra_note: this.runNote(),
      });
      this.closeModals();
      this.openSpace.emit(sid);
    } catch (err) {
      this.runError.set((err as Error).message);
    } finally {
      this.runBusy.set(false);
    }
  }
}
