import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from "@angular/core";

import {
  api,
  formatModelShortName,
  getCachedModels,
  loadThreadModelPref,
  saveThreadModelPref,
  THINKING_LABELS,
  type Artifact,
  type ModelOption,
  type ModelsCatalog,
  type Person,
  type PresenceViewer,
  type Skill,
  type TaskSteer,
  type ThinkingLevel,
  type UploadedFile,
} from "../api";
import { HlmBadgeDirective, HlmButtonDirective } from "../hlm";
import { formatBytes, IconComponent } from "../ui";
import { ModelPickerPopoverComponent } from "./model-picker-popover";

const LEVEL_ORDER: readonly ThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

type AutocompleteItem = {
  id: string;
  kind: "agent" | "member" | "skill" | "file";
  label: string;
  subtitle: string;
  badge: string;
  insertText?: string;
  skill?: Skill;
  file?: Artifact;
};

@Component({
  selector: "conclave-composer",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmBadgeDirective, HlmButtonDirective, IconComponent, ModelPickerPopoverComponent],
  host: {
    style: "display: contents",
    "(document:click)": "onDocClick($event)",
  },
  template: `
    <div class="composer">
      @if (otherTypers().length) {
        <div class="typing-bar" aria-live="polite">
          <span class="typing-dots"><span></span><span></span><span></span></span>
          <span>{{ typingSummary() }}</span>
        </div>
      }
      @if (selectedSkill(); as sk) {
        <form class="skill-bar" (submit)="runSelectedSkill($event, sk)">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <conclave-icon name="wand" color="var(--brand-accent)" [size]="14" />
              <code class="md-inline-code">/{{ sk.slug }}</code>
              <b style="font-size: 13px">{{ sk.name }}</b>
              <span hlmBadge variant="outline">&#64;{{ sk.preferred_role }}</span>
            </div>
            <button class="link-btn" type="button" (click)="selectedSkill.set(undefined)">Cancel</button>
          </div>
          @if (sk.parameters.length) {
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px">
              @for (p of sk.parameters; track p.name) {
                <label class="field" style="font-size: 11.5px">
                  {{ p.label || p.name }}{{ p.required ? " *" : "" }}
                  @if (p.type === "select" && (p.options?.length ?? 0) > 0) {
                    <select class="field-select" style="height: 32px; font-size: 12.5px" [required]="!!p.required"
                      (change)="setSkillValue(p.name, $any($event.target).value)">
                      @if (!p.required) {
                        <option value="" [selected]="!(skillValues()[p.name])">—</option>
                      }
                      @for (opt of p.options!; track opt) {
                        <option [value]="opt" [selected]="opt === (skillValues()[p.name] ?? '')">{{ opt }}</option>
                      }
                    </select>
                  } @else {
                    <input [type]="p.type === 'number' ? 'number' : 'text'" [attr.step]="p.type === 'number' ? 'any' : null"
                      style="height: 32px; font-size: 12.5px" [value]="skillValues()[p.name] ?? ''"
                      (input)="setSkillValue(p.name, $any($event.target).value)"
                      [placeholder]="p.placeholder || p.default || ''" [required]="!!p.required" />
                  }
                </label>
              }
            </div>
          }
          <div style="display: flex; gap: 8px; align-items: center">
            <input style="flex: 1; height: 32px; border: 1px solid var(--line-strong); border-radius: 7px; padding: 0 10px; font: inherit; font-size: 12.5px; background: var(--card); color: var(--text)"
              [value]="skillExtraNote()" (input)="skillExtraNote.set($any($event.target).value)"
              placeholder="Optional extra instructions or focus…" />
            <button hlmBtn variant="default" size="sm" type="submit" [disabled]="sending()">
              {{ sending() ? "Running…" : ("Run /" + sk.slug) }}
            </button>
          </div>
        </form>
      }
      @if (stagedLocalFiles().length || pendingFiles().length || uploading()) {
        <div class="chips" style="margin-bottom: 8px">
          @for (sf of stagedLocalFiles(); track sf.id) {
            <span class="chip" style="background: var(--accent-bg); border-color: var(--accent-line); color: var(--accent-ink)">
              <conclave-icon name="file" [size]="13" color="var(--accent-ink)" />
              <span>{{ sf.file.name }}</span>
              <span class="lbl">· {{ formatFileSize(sf.file.size) }}</span>
              <button type="button" class="link-btn" style="margin-left: 2px; color: var(--soft)"
                aria-label="Remove staged file" (click)="removeStagedLocalFile(sf.id)">×</button>
            </span>
          }
          @for (pf of pendingFiles(); track pf.artifact_id) {
            <span class="chip" style="background: var(--accent-bg); border-color: var(--accent-line); color: var(--accent-ink)">
              <conclave-icon name="file" [size]="13" color="var(--accent-ink)" />
              <span>{{ pf.name }}</span>
              @if (pf.page_count) { <span class="lbl">· {{ pf.page_count }}{{ pf.kind === 'xlsx' ? 'sh' : 'p' }}</span> }
              <button type="button" class="link-btn" style="margin-left: 2px; color: var(--soft)"
                aria-label="Remove attachment" (click)="removePendingFile(pf.artifact_id)">×</button>
            </span>
          }
          @if (uploading()) {
            <span class="chip"><span class="dot running"></span> Uploading &amp; indexing…</span>
          }
        </div>
      }
      <div class="composer-anchor">
        @if (acTrigger(); as trig) {
          @if (acItems().length || trig.mode === "/") {
            <div id="composer-ac-list" class="ac-popover" role="listbox" aria-label="Suggestions">
              <div class="ac-head">
                <span>
                  @if (trig.mode === "@") { Agents &amp; teammates }
                  @else if (trig.mode === "/") { Skills &amp; slash templates }
                  @else { Attach uploaded room file }
                </span>
                @if (trig.mode === "/") {
                  <button class="link-btn" type="button" style="font-size: 11px; text-transform: none"
                    (mousedown)="$event.preventDefault()" (click)="acDismissed.set(true); openSkills.emit()">
                    Manage library →
                  </button>
                }
              </div>
              @for (item of acItems(); track item.id; let idx = $index) {
                <button [id]="'ac-opt-' + idx" class="ac-item" type="button" role="option"
                  [class.active]="idx === acIndex()"
                  [attr.aria-selected]="idx === acIndex()"
                  (mousedown)="$event.preventDefault()"
                  (click)="pickAutocomplete(item)">
                  <conclave-icon [name]="item.kind === 'skill' ? 'wand' : (item.kind === 'file' ? 'file' : (item.kind === 'agent' ? 'spark' : 'user'))"
                    [color]="item.kind === 'skill' || item.kind === 'agent' ? 'var(--brand-accent)' : 'var(--muted-text)'" [size]="14" />
                  <div style="flex: 1; min-width: 0">
                    <div style="font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ item.label }}</div>
                    @if (item.subtitle) {
                      <div class="lbl" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ item.subtitle }}</div>
                    }
                  </div>
                  <span hlmBadge variant="outline">{{ item.badge }}</span>
                </button>
              } @empty {
                <div class="empty" style="padding: 8px">No matching skills. Click "Manage library →" to create one.</div>
              }
            </div>
          }
        }
        <form (submit)="send($event, true)">
          <input #fileInput type="file" multiple accept=".pdf,.xlsx,.docx,.pptx,.csv,.md,.txt,.json" style="display: none"
            (change)="onFilePicked($event)" />
          <button hlmBtn variant="ghost" size="icon" type="button" class="composer-attach-btn"
            title="Attach PDF, Word, Excel, PowerPoint, CSV, or Markdown"
            aria-label="Attach file" [disabled]="uploading()" (click)="fileInput.click()">
            <conclave-icon name="paperclip" [size]="15" />
          </button>
          <button class="composer-quick-chip" type="button" aria-label="Insert skill command"
            (mousedown)="$event.preventDefault()" (click)="insertTrigger('/')">/</button>
          <label class="sr-only" for="msg">Message</label>
          <textarea #composerEl id="msg" rows="1" class="composer-area"
            role="combobox"
            aria-autocomplete="list"
            aria-controls="composer-ac-list"
            [attr.aria-expanded]="acOpen()"
            [attr.aria-activedescendant]="acActiveId()"
            [value]="draft()"
            (input)="onDraftInput($event)"
            (click)="syncCaret($event)"
            (keyup)="syncCaret($event)"
            (keydown)="onComposerKeydown($event, true)"
            (blur)="onComposerBlur()"
            (paste)="onComposerPaste($event)"
            [placeholder]="composerPlaceholder()"></textarea>
          <div class="composer-submit-group">
            @if (spaceKind() !== "personal") {
              <button hlmBtn variant="outline" size="sm" type="button" class="composer-lead-btn"
                title="Send as a regular message without invoking the agent"
                [disabled]="sending()" (click)="sendAsChat($event)">
                <span class="lead-full">Send as regular message</span><span class="lead-short">Message</span>
              </button>
            }
            @if (activeSteerTaskId()) {
              @if (steerMode() && draft().trim().length > 0) {
                @if (activeSteerCanStop()) {
                  <button hlmBtn variant="destructive" size="sm" type="button" class="composer-stop-btn"
                    title="Stop running agent" aria-label="Stop running agent"
                    [disabled]="stopping()" (click)="stopActiveRun()">
                    <span class="stop-sq" aria-hidden="true"></span>
                  </button>
                }
                <button hlmBtn variant="default" size="sm" type="submit" [disabled]="sending()">{{ sending() ? "…" : "Steer" }}</button>
              } @else if (activeSteerCanStop() && !hasFilesStaged()) {
                <button hlmBtn variant="destructive" size="sm" type="button" class="composer-stop-btn"
                  aria-label="Stop running agent" [disabled]="stopping()" (click)="stopActiveRun()">
                  <span class="stop-sq" aria-hidden="true"></span>
                  <span>{{ stopping() ? "Stopping…" : "Stop" }}</span>
                </button>
              } @else {
                <button hlmBtn variant="default" size="sm" type="submit" [disabled]="sending()">{{ sending() ? "…" : (steerMode() ? "Steer" : "Send") }}</button>
              }
            } @else {
              <button hlmBtn variant="default" size="sm" type="submit" [disabled]="sending()">{{ sending() ? "…" : "Send" }}</button>
            }
          </div>
        </form>
      </div>
      @if (steerMode()) {
        <div class="steer-composer-bar" role="status">
          <span class="dot running" style="width: 6px; height: 6px"></span>
          <span>Steering running agent · message queues greyed out until read</span>
        </div>
      }
      <div class="composer-meta-row" (click)="$event.stopPropagation()">
        <div class="composer-controls">
          @if (modelsCatalog(); as cat) {
            <div class="model-anchor">
              <button type="button" class="model-pill" [class.is-custom]="!!selectedModelId()"
                aria-haspopup="listbox" [attr.aria-expanded]="modelMenuOpen()"
                aria-label="Choose model for this thread"
                (click)="toggleModelMenu()">
                <conclave-icon name="spark" [size]="11" [color]="selectedModelId() ? 'var(--brand-accent)' : 'var(--muted-text)'" />
                <span class="model-pill-label">{{ activeModelLabel() }}</span>
                @if (!selectedModelId()) {
                  <span class="model-pill-tag">Default</span>
                }
                <conclave-icon name="chevron-down" [size]="11" />
              </button>
              @if (modelMenuOpen()) {
                @defer (on immediate) {
                  <conclave-model-popover
                    [me]="me()"
                    [catalog]="cat"
                    [selectedModelId]="selectedModelId()"
                    (picked)="pickModel($event)" />
                }
              }
            </div>

            @if (supportedThinkingLevels().length > 1) {
              <div class="model-anchor">
                <button type="button" class="model-pill" [class.is-custom]="!!selectedThinking()"
                  aria-haspopup="listbox" [attr.aria-expanded]="thinkMenuOpen()"
                  aria-label="Configure thinking level for this thread"
                  (click)="toggleThinkMenu()">
                  <span class="model-pill-k">Thinking</span>
                  <span class="model-pill-label">{{ activeThinkingLabel() }}</span>
                  <conclave-icon name="chevron-down" [size]="11" />
                </button>
                @if (thinkMenuOpen()) {
                  @defer (on immediate) {
                    <conclave-model-popover
                      mode="thinking"
                      [me]="me()"
                      [catalog]="cat"
                      [thinkingLevels]="supportedThinkingLevels()"
                      [selectedThinking]="selectedThinking()"
                      (pickedThinking)="pickThinking($event)" />
                  }
                }
              </div>
            }
          }
        </div>
        <span class="lbl composer-hint"><code>&#64;</code> mention · <code>/</code> skill · <code>#</code> file · Enter to {{ steerMode() ? "steer" : "send" }}</span>
      </div>
      @if (error()) {
        <p class="error">{{ error() }}</p>
      }
    </div>
  `,
})
export class SpaceComposerComponent {
  readonly spaceId = input.required<string>();
  readonly spaceKind = input<"personal" | "private" | "division">("personal");
  readonly currentEpoch = input<number>(1);
  readonly me = input.required<string>();
  readonly myName = input<string>("");
  readonly people = input<Person[]>([]);
  readonly onlineSet = input<Set<string>>(new Set());
  readonly typers = input<PresenceViewer[]>([]);
  readonly skills = input<Skill[]>([]);
  readonly files = input<Artifact[]>([]);
  readonly externalError = input<string | undefined>(undefined);
  readonly activeSteerTaskId = input<string | null>(null);
  readonly activeSteerRole = input<string | null>(null);
  readonly activeSteerCanStop = input<boolean>(false);

  readonly typingChange = output<boolean>();
  readonly openSkills = output<void>();
  readonly activityChanged = output<void>();
  readonly uploaded = output<void>();
  readonly errorCleared = output<void>();
  readonly steered = output<{ taskId: string; steer: TaskSteer }>();
  readonly stopped = output<string>();

  protected readonly formatFileSize = formatBytes;
  protected readonly stagedLocalFiles = signal<{ id: string; file: File }[]>([]);
  protected readonly stopping = signal(false);
  protected readonly hasFilesStaged = computed(
    () => this.pendingFiles().length > 0 || this.stagedLocalFiles().length > 0,
  );
  protected readonly steerMode = computed(
    () =>
      Boolean(this.activeSteerTaskId()) &&
      !this.hasFilesStaged() &&
      !this.selectedSkill(),
  );
  protected readonly composerPlaceholder = computed(() => {
    if (this.steerMode()) {
      return "Steer the running agent (queues until next step)…";
    }
    return this.spaceKind() === "personal"
      ? "Ask your agent…"
      : "Ask the agent (Enter) or send a regular message…";
  });

  protected readonly draft = signal("");
  protected readonly localError = signal<string | undefined>(undefined);
  protected readonly error = computed(() => this.localError() || this.externalError());
  protected readonly pendingFiles = signal<UploadedFile[]>([]);
  protected readonly uploading = signal(false);
  protected readonly sending = signal(false);
  protected readonly selectedSkill = signal<Skill | undefined>(undefined);
  protected readonly skillValues = signal<Record<string, string>>({});
  protected readonly skillExtraNote = signal("");
  protected readonly cursorPos = signal(0);
  protected readonly acDismissed = signal(false);
  protected readonly acIndex = signal(0);

  protected readonly modelsCatalog = signal<ModelsCatalog | undefined>(getCachedModels());
  protected readonly selectedModelId = signal<string | null>(null);
  protected readonly selectedThinking = signal<ThinkingLevel | null>(null);
  protected readonly modelMenuOpen = signal(false);
  protected readonly thinkMenuOpen = signal(false);

  protected readonly effectiveModelOption = computed<ModelOption | undefined>(() => {
    const cat = this.modelsCatalog();
    if (!cat) return undefined;
    const id = this.selectedModelId() || cat.default_model;
    const found = cat.models.find((m) => m.id === id);
    if (found) return found;
    if (cat.allow_custom && id) {
      return {
        id,
        name: formatModelShortName(id, cat),
        group: "Custom",
        reasoning: true,
        thinking_levels: ["off", "minimal", "low", "medium", "high"],
      };
    }
    return cat.models[0];
  });

  protected readonly activeModelLabel = computed(() => {
    const cat = this.modelsCatalog();
    if (!cat) return "Model";
    const id = this.selectedModelId() || cat.default_model;
    return formatModelShortName(id, cat);
  });

  protected readonly supportedThinkingLevels = computed<ThinkingLevel[]>(() => {
    const opt = this.effectiveModelOption();
    return opt?.thinking_levels ?? ["off"];
  });

  protected readonly activeThinkingLabel = computed(() => {
    const lvl = this.selectedThinking();
    return lvl ? THINKING_LABELS[lvl] : "Auto";
  });

  private readonly composerEl = viewChild<ElementRef<HTMLTextAreaElement>>("composerEl");

  protected readonly otherTypers = computed(() =>
    this.typers().filter((t) => t.principal_id !== this.me()),
  );
  protected readonly typingSummary = computed(() => {
    const list = this.otherTypers().map((t) => t.display_name);
    if (!list.length) return "";
    if (list.length === 1) return `${list[0]} is typing…`;
    if (list.length === 2) return `${list[0]} and ${list[1]} are typing…`;
    return `${list[0]} and ${list.length - 1} others are typing…`;
  });

  protected readonly acTrigger = computed(() => {
    if (this.acDismissed() || this.selectedSkill()) return null;
    const text = this.draft();
    const pos = Math.min(this.cursorPos(), text.length);
    const before = text.slice(0, pos);
    const m = /(?:^|\s)([@/#])([^\s@/#]*)$/.exec(before);
    if (!m) return null;
    const mode = m[1] as "@" | "/" | "#";
    const query = (m[2] ?? "").toLowerCase();
    const start = pos - query.length - 1;
    return { mode, query, start, end: pos };
  });

  protected readonly acItems = computed<AutocompleteItem[]>(() => {
    const trig = this.acTrigger();
    if (!trig) return [];
    const q = trig.query;
    if (trig.mode === "@") {
      const agents: AutocompleteItem[] = [
        { id: "ag:lead", kind: "agent", label: "@lead", subtitle: "Lead agent (research, synthesis, delegation)", badge: "Agent", insertText: "@lead " },
        { id: "ag:analyst", kind: "agent", label: "@analyst", subtitle: "Analyst sandbox (Python, Excel, charts)", badge: "Agent", insertText: "@analyst " },
        { id: "ag:researcher", kind: "agent", label: "@researcher", subtitle: "Fast multi-source research & citations", badge: "Agent", insertText: "@researcher " },
        { id: "ag:reviewer", kind: "agent", label: "@reviewer", subtitle: "Compliance & citation audit reviewer", badge: "Agent", insertText: "@reviewer " },
      ];
      const members: AutocompleteItem[] = this.people()
        .filter((p) => p.principal_id !== this.me())
        .map((p) => ({
          id: `mem:${p.principal_id}`,
          kind: "member" as const,
          label: `@${p.principal_id}`,
          subtitle: p.display_name,
          badge: this.onlineSet().has(p.principal_id) ? "Live" : "Member",
          insertText: `@${p.principal_id} `,
        }));
      return [...agents, ...members]
        .filter((it) => !q || it.label.toLowerCase().includes(q) || it.subtitle.toLowerCase().includes(q))
        .slice(0, 8);
    }
    if (trig.mode === "/") {
      return this.skills()
        .filter((sk) => !q || sk.slug.toLowerCase().includes(q) || sk.name.toLowerCase().includes(q) || sk.tags.some((t) => t.includes(q)))
        .slice(0, 8)
        .map((sk) => ({
          id: `sk:${sk.skill_id}`,
          kind: "skill" as const,
          label: `/${sk.slug} — ${sk.name}`,
          subtitle: sk.description,
          badge: sk.kind === "skill" ? "Skill" : "Template",
          skill: sk,
        }));
    }
    return this.files()
      .filter((f) => Boolean(f.uploaded_by))
      .filter((f) => !q || f.name.toLowerCase().includes(q))
      .slice(0, 8)
      .map((f) => ({
        id: `fl:${f.artifact_id}`,
        kind: "file" as const,
        label: f.name,
        subtitle: `${f.kind.toUpperCase()}${f.page_count ? ` · ${f.page_count}p` : ""}`,
        badge: "Attach",
        file: f,
      }));
  });

  protected readonly acOpen = computed(() => {
    const trig = this.acTrigger();
    return Boolean(trig && (this.acItems().length > 0 || trig.mode === "/"));
  });
  protected readonly acActiveId = computed(() => {
    if (!this.acOpen() || !this.acItems().length) return null;
    return `ac-opt-${Math.min(this.acIndex(), this.acItems().length - 1)}`;
  });

  constructor() {
    effect((onCleanup) => {
      this.me();
      let cancelled = false;
      void api
        .models()
        .then((cat) => {
          if (!cancelled) this.modelsCatalog.set(cat);
        })
        .catch(() => undefined);
      onCleanup(() => {
        cancelled = true;
      });
    });
    effect(() => {
      const sid = this.spaceId();
      const principal = this.me();
      const cat = this.modelsCatalog();
      untracked(() => {
        this.modelMenuOpen.set(false);
        this.thinkMenuOpen.set(false);
        if (cat) {
          const pref = loadThreadModelPref(principal, sid, cat.provider);
          this.selectedModelId.set(pref.modelId);
          this.selectedThinking.set(pref.thinkingLevel);
        }
      });
    });
    effect(() => {
      this.spaceId();
      untracked(() => {
        this.stagedLocalFiles.set([]);
        this.pendingFiles.set([]);
        this.draft.set("");
        this.cursorPos.set(0);
        this.acDismissed.set(false);
        this.acIndex.set(0);
        this.selectedSkill.set(undefined);
        this.skillValues.set({});
        this.skillExtraNote.set("");
        this.localError.set(undefined);
      });
    });
    // LOW-D: Clear older composer error whenever parent emits a fresher error (e.g. failed pin or Leave).
    effect(() => {
      const ext = this.externalError();
      if (ext) {
        untracked(() => this.localError.set(undefined));
      }
    });
  }

  /** Called by parent SpaceView when user clicks "Open in Analyst sandbox" on an artifact. */
  stageArtifactForSandbox(a: Artifact) {
    this.pendingFiles.update((list) =>
      list.some((x) => x.artifact_id === a.artifact_id)
        ? list
        : [
            ...list,
            {
              artifact_id: a.artifact_id,
              space_id: this.spaceId(),
              epoch: a.epoch ?? this.currentEpoch(),
              name: a.name,
              kind: a.kind,
              size_bytes: a.size_bytes ?? 0,
              page_count: a.page_count ?? null,
              chunk_count: 0,
              meta: a.meta ?? {},
              uploaded_by: a.uploaded_by ?? this.me(),
              message_id: null,
            },
          ],
    );
    const cur = this.draft().trim();
    if (!cur.startsWith("@analyst")) {
      this.draft.set(`@analyst Analyze ${a.title || a.name}: ${cur}`.trimEnd() + (cur ? "" : " "));
    }
    setTimeout(() => this.composerEl()?.nativeElement.focus());
  }

  /** Stage dropped, picked, or pasted files in the input bar so the user can review/remove before upload. */
  stageFiles(files: File[]) {
    this.localError.set(undefined);
    this.errorCleared.emit();
    const currentCount = this.stagedLocalFiles().length + this.pendingFiles().length;
    const room = Math.max(0, 5 - currentCount);
    const accepted = files.slice(0, room);
    const skipped = files.length - accepted.length;
    if (accepted.length) {
      const additions = accepted.map((file, idx) => ({
        id: `loc_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
        file,
      }));
      this.stagedLocalFiles.update((list) => [...list, ...additions]);
    }
    if (skipped > 0) {
      this.localError.set(
        `You can attach up to 5 files per message (${skipped} extra ${skipped === 1 ? "file was" : "files were"} skipped).`,
      );
    }
    setTimeout(() => this.composerEl()?.nativeElement.focus());
  }

  protected removeStagedLocalFile(localId: string) {
    this.stagedLocalFiles.update((list) => list.filter((f) => f.id !== localId));
  }

  protected async stopActiveRun() {
    const tid = this.activeSteerTaskId();
    if (!tid || this.stopping()) return;
    this.stopping.set(true);
    this.localError.set(undefined);
    this.errorCleared.emit();
    try {
      await api.cancelRun(tid);
      this.stopped.emit(tid);
    } catch (err) {
      this.localError.set((err as Error).message);
    } finally {
      this.stopping.set(false);
    }
  }

  private async uploadStagedLocalFiles(
    sid: string,
    postDirectly: boolean,
    caption?: string,
  ): Promise<UploadedFile[]> {
    const queued = this.stagedLocalFiles();
    if (!queued.length) return [];
    this.uploading.set(true);
    const uploaded: UploadedFile[] = [];
    try {
      for (let i = 0; i < queued.length; i++) {
        const item = queued[i]!;
        const res = await api.uploadFile(sid, item.file, {
          postMessage: postDirectly,
          caption: postDirectly && i === 0 && caption ? caption : undefined,
        });
        uploaded.push(res);
        if (this.spaceId() === sid) {
          this.stagedLocalFiles.update((list) => list.filter((x) => x.id !== item.id));
        }
      }
      if (this.spaceId() === sid && uploaded.length) {
        this.uploaded.emit();
      }
      return uploaded;
    } finally {
      this.uploading.set(false);
    }
  }

  isAutocompleteOpen(): boolean {
    return this.acOpen();
  }

  dismissEscape(): boolean {
    if (this.modelMenuOpen() || this.thinkMenuOpen()) {
      this.modelMenuOpen.set(false);
      this.thinkMenuOpen.set(false);
      return true;
    }
    if (this.acOpen()) {
      this.acDismissed.set(true);
      return true;
    }
    if (this.selectedSkill()) {
      this.selectedSkill.set(undefined);
      return true;
    }
    return false;
  }

  protected onDocClick(_e: Event) {
    if (this.modelMenuOpen()) this.modelMenuOpen.set(false);
    if (this.thinkMenuOpen()) this.thinkMenuOpen.set(false);
  }

  protected toggleModelMenu() {
    this.thinkMenuOpen.set(false);
    this.modelMenuOpen.update((v) => !v);
  }

  protected toggleThinkMenu() {
    this.modelMenuOpen.set(false);
    this.thinkMenuOpen.update((v) => !v);
  }

  private persistModelPref() {
    const cat = this.modelsCatalog();
    if (!cat) return;
    saveThreadModelPref(this.me(), this.spaceId(), {
      provider: cat.provider,
      modelId: this.selectedModelId(),
      thinkingLevel: this.selectedThinking(),
    });
  }

  private clampSelectedThinkingForModel() {
    const cur = this.selectedThinking();
    if (!cur) return;
    const levels = this.supportedThinkingLevels();
    if (levels.length <= 1) {
      this.selectedThinking.set(null);
      return;
    }
    if (levels.includes(cur)) return;
    const targetIdx = LEVEL_ORDER.indexOf(cur);
    let best = levels[0]!;
    let bestDist = Infinity;
    for (const lvl of levels) {
      const dist = Math.abs(LEVEL_ORDER.indexOf(lvl) - targetIdx);
      if (dist < bestDist) {
        bestDist = dist;
        best = lvl;
      }
    }
    this.selectedThinking.set(best);
  }

  protected pickModel(modelId: string | null) {
    this.selectedModelId.set(modelId);
    this.modelMenuOpen.set(false);
    this.clampSelectedThinkingForModel();
    this.persistModelPref();
  }

  protected pickThinking(level: ThinkingLevel | null) {
    this.selectedThinking.set(level);
    this.thinkMenuOpen.set(false);
    this.persistModelPref();
  }

  private currentRunModelOpts(): {
    model_id?: string;
    thinking_level?: ThinkingLevel;
  } {
    const model_id = this.selectedModelId() || undefined;
    const levels = this.supportedThinkingLevels();
    const rawThink = this.selectedThinking();
    const thinking_level =
      rawThink && levels.length > 1 ? rawThink : undefined;
    return {
      ...(model_id ? { model_id } : {}),
      ...(thinking_level ? { thinking_level } : {}),
    };
  }

  protected onDraftInput(e: Event) {
    const el = e.target as HTMLTextAreaElement;
    this.draft.set(el.value);
    this.cursorPos.set(el.selectionStart ?? el.value.length);
    this.acDismissed.set(false);
    this.acIndex.set(0);
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    this.typingChange.emit(el.value.trim().length > 0);
  }

  protected insertTrigger(ch: "@" | "/" | "#") {
    const el = this.composerEl()?.nativeElement;
    const cur = this.draft();
    const pos = el?.selectionStart ?? cur.length;
    const before = cur.slice(0, pos);
    const after = cur.slice(pos);
    const needsSpace = before.length > 0 && !/\s$/.test(before);
    const inserted = (needsSpace ? " " : "") + ch;
    const next = before + inserted + after;
    const nextPos = before.length + inserted.length;
    this.draft.set(next);
    this.cursorPos.set(nextPos);
    this.acDismissed.set(false);
    this.acIndex.set(0);
    setTimeout(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextPos, nextPos);
    });
  }

  protected syncCaret(e: Event) {
    const el = e.target as HTMLTextAreaElement;
    if (e instanceof KeyboardEvent && ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) {
      return;
    }
    this.cursorPos.set(el.selectionStart ?? el.value.length);
    this.acIndex.set(0);
  }

  protected onComposerBlur() {
    this.typingChange.emit(false);
    this.acDismissed.set(true);
  }

  protected onComposerKeydown(e: KeyboardEvent, personal: boolean) {
    const trig = this.acTrigger();
    const items = this.acItems();
    if (trig) {
      if (e.key === "Escape") {
        e.preventDefault();
        this.acDismissed.set(true);
        return;
      }
      if (items.length > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          this.acIndex.update((i) => (i + 1) % items.length);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          this.acIndex.update((i) => (i - 1 + items.length) % items.length);
          return;
        }
        if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          const picked = items[Math.min(this.acIndex(), items.length - 1)];
          if (picked) this.pickAutocomplete(picked);
          return;
        }
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void this.send(e, personal);
    }
  }

  protected pickAutocomplete(item: AutocompleteItem) {
    const trig = this.acTrigger();
    const cur = this.draft();
    const before = trig ? cur.slice(0, trig.start) : cur;
    const after = trig ? cur.slice(trig.end) : "";
    if (item.kind === "skill" && item.skill) {
      const sk = item.skill;
      this.draft.set((before + after).trim());
      this.selectedSkill.set(sk);
      const defaults: Record<string, string> = {};
      for (const p of sk.parameters ?? []) {
        defaults[p.name] =
          p.default ||
          (p.type === "select" && p.required && p.options?.length ? p.options[0]! : "");
      }
      this.skillValues.set(defaults);
      this.skillExtraNote.set("");
      this.acDismissed.set(true);
      return;
    }
    if (item.kind === "file" && item.file) {
      const f = item.file;
      this.draft.set((before + after).trimStart());
      this.pendingFiles.update((list) =>
        list.some((x) => x.artifact_id === f.artifact_id)
          ? list
          : [
              ...list,
              {
                artifact_id: f.artifact_id,
                space_id: this.spaceId(),
                epoch: this.currentEpoch(),
                name: f.name,
                kind: f.kind,
                size_bytes: f.size_bytes ?? 0,
                page_count: f.page_count ?? null,
                chunk_count: 0,
                meta: f.meta ?? {},
                uploaded_by: f.uploaded_by ?? this.me(),
                message_id: null,
              },
            ],
      );
      this.acDismissed.set(true);
      return;
    }
    const ins = item.insertText ?? "";
    const next = `${before}${ins}${after}`;
    this.draft.set(next);
    const nextPos = before.length + ins.length;
    this.cursorPos.set(nextPos);
    this.acDismissed.set(true);
    const el = this.composerEl()?.nativeElement;
    if (el) {
      setTimeout(() => {
        el.focus();
        el.setSelectionRange(nextPos, nextPos);
      });
    }
  }

  protected setSkillValue(name: string, val: string) {
    this.skillValues.update((m) => ({ ...m, [name]: val }));
  }

  protected async runSelectedSkill(e: Event, sk: Skill) {
    e.preventDefault();
    if (this.sending()) return;
    const sid = this.spaceId();
    this.sending.set(true);
    this.localError.set(undefined);
    this.errorCleared.emit();
    const attIds = this.pendingFiles().map((f) => f.artifact_id);
    const sentSet = new Set(attIds);
    try {
      const newlyUploaded = await this.uploadStagedLocalFiles(sid, false);
      if (this.spaceId() !== sid) return;
      const allAttIds = [...attIds, ...newlyUploaded.map((u) => u.artifact_id)];
      await api.runSkill(sk.skill_id, {
        space_id: sid,
        values: this.skillValues(),
        extra_note: this.skillExtraNote(),
        artifact_ids: allAttIds,
        ...this.currentRunModelOpts(),
      });
      if (this.spaceId() === sid) {
        this.selectedSkill.set(undefined);
        this.skillValues.set({});
        this.skillExtraNote.set("");
        if (sentSet.size > 0) {
          this.pendingFiles.update((list) => list.filter((f) => !sentSet.has(f.artifact_id)));
        }
        this.typingChange.emit(false);
      }
    } catch (err) {
      if (this.spaceId() === sid) this.localError.set((err as Error).message);
    } finally {
      this.sending.set(false);
    }
  }

  protected onComposerPaste(e: ClipboardEvent) {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length) {
      e.preventDefault();
      this.stageFiles(files);
    }
  }

  protected onFilePicked(e: Event) {
    const inp = e.target as HTMLInputElement;
    const files = Array.from(inp.files ?? []);
    inp.value = "";
    if (files.length) this.stageFiles(files);
  }

  protected removePendingFile(artifactId: string) {
    this.pendingFiles.update((list) => list.filter((f) => f.artifact_id !== artifactId));
  }

  protected async sendAsChat(e: Event) {
    await this.send(e, false, true);
  }

  protected async send(e: Event, ask: boolean, forceChat = false) {
    e.preventDefault();
    if (this.sending()) return;
    const sid = this.spaceId();
    const text = this.draft().trim();
    const stagedExisting = this.pendingFiles();
    const stagedLocal = this.stagedLocalFiles();
    if (!text && !stagedExisting.length && !stagedLocal.length) return;
    // Unified steering: when an agent run is active in this space, Enter/Steer queues a steer message!
    const steerTarget = !forceChat && this.steerMode() ? this.activeSteerTaskId() : null;
    if (steerTarget && text && !text.startsWith("/")) {
      this.sending.set(true);
      this.localError.set(undefined);
      this.errorCleared.emit();
      try {
        const res = await api.steerRun(steerTarget, text);
        if (this.spaceId() === sid) {
          this.draft.set("");
          this.typingChange.emit(false);
          const steerRec: TaskSteer = res?.steer ?? {
            steerId: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            rootTaskId: steerTarget,
            author: this.me(),
            text,
            applied: false,
          };
          this.steered.emit({ taskId: steerTarget, steer: steerRec });
        }
      } catch (err) {
        if (this.spaceId() === sid) this.localError.set((err as Error).message);
      } finally {
        this.sending.set(false);
      }
      return;
    }
    // Pass2-M17: Guard sending BEFORE awaiting uploads/resolveSkill and lock target room id `sid`.
    this.sending.set(true);
    this.localError.set(undefined);
    this.errorCleared.emit();
    const existingIds = stagedExisting.map((f) => f.artifact_id);
    const sentExistingSet = new Set(existingIds);
    try {
      if (forceChat) {
        if (stagedLocal.length) {
          await this.uploadStagedLocalFiles(sid, true, text || undefined);
          if (this.spaceId() !== sid) return;
        } else if (text) {
          await api.post(sid, text);
        }
        this.activityChanged.emit();
        if (this.spaceId() === sid) {
          this.draft.set("");
          this.typingChange.emit(false);
        }
        return;
      }
      const newlyUploaded = await this.uploadStagedLocalFiles(sid, false);
      if (this.spaceId() !== sid) return;
      const attIds = [...existingIds, ...newlyUploaded.map((u) => u.artifact_id)];
      const allStagedNames = [
        ...stagedExisting.map((f) => f.name),
        ...newlyUploaded.map((f) => f.name),
      ];
      const slashMatch = /^\/([a-z0-9][a-z0-9-]{1,47})(?:\s+([\s\S]*))?$/i.exec(text);
      if (slashMatch) {
        const slug = slashMatch[1]!.toLowerCase();
        const rest = (slashMatch[2] ?? "").trim();
        let sk: Skill | undefined;
        try {
          sk = await api.resolveSkill(sid, slug);
        } catch {
          sk = undefined;
        }
        if (this.spaceId() !== sid) return;
        if (sk) {
          const vals: Record<string, string> = {};
          const reqParams = (sk.parameters ?? []).filter((p) => p.required);
          for (const p of sk.parameters ?? []) {
            vals[p.name] =
              p.default ||
              (p.type === "select" && p.required && p.options?.length ? p.options[0]! : "");
          }
          if (rest && reqParams.length === 1) {
            vals[reqParams[0]!.name] = rest;
          }
          const missingReq = reqParams.some((p) => !(vals[p.name] || "").trim());
          if (missingReq) {
            // Preserve newly uploaded files as pendingFiles so they stay attached when the skill form submits.
            if (newlyUploaded.length) {
              this.pendingFiles.update((list) => [...list, ...newlyUploaded]);
            }
            this.draft.set("");
            this.selectedSkill.set(sk);
            this.skillValues.set(vals);
            this.skillExtraNote.set(rest && reqParams.length !== 1 ? rest : "");
            return;
          }
          await api.runSkill(sk.skill_id, {
            space_id: sid,
            values: vals,
            extra_note: reqParams.length === 1 ? "" : rest,
            artifact_ids: attIds,
            ...this.currentRunModelOpts(),
          });
          this.activityChanged.emit();
          if (this.spaceId() === sid) {
            this.draft.set("");
            this.typingChange.emit(false);
            if (sentExistingSet.size > 0) {
              this.pendingFiles.update((list) => list.filter((f) => !sentExistingSet.has(f.artifact_id)));
            }
          }
          return;
        }
      }
      const roleMention = /^@(conclave|lead|analyst|researcher|reviewer)\b\s*/i.exec(text);
      const targetRole =
        roleMention && roleMention[1]!.toLowerCase() !== "conclave"
          ? roleMention[1]!.toLowerCase()
          : "lead";
      const effectiveText = text || `Analyze ${allStagedNames.join(", ")}`;
      if (ask || roleMention || attIds.length > 0) {
        await api.startRun(
          sid,
          roleMention ? effectiveText.slice(roleMention[0].length) || effectiveText : effectiveText,
          undefined,
          attIds,
          targetRole,
          this.currentRunModelOpts(),
        );
        this.activityChanged.emit();
      } else {
        await api.post(sid, effectiveText);
        this.activityChanged.emit();
      }
      if (this.spaceId() === sid) {
        this.draft.set("");
        this.typingChange.emit(false);
        // Only remove the files that were actually sent, preserving any added mid-request (L3).
        if (sentExistingSet.size > 0) {
          this.pendingFiles.update((list) => list.filter((f) => !sentExistingSet.has(f.artifact_id)));
        }
      }
    } catch (err) {
      if (this.spaceId() === sid) this.localError.set((err as Error).message);
    } finally {
      this.sending.set(false);
    }
  }
}
