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
  type Artifact,
  type Person,
  type PresenceViewer,
  type Skill,
  type TaskSteer,
  type UploadedFile,
} from "../api";
import { HlmBadgeDirective, HlmButtonDirective } from "../hlm";
import { IconComponent } from "../ui";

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
  imports: [HlmBadgeDirective, HlmButtonDirective, IconComponent],
  host: { style: "display: contents" },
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
      @if (pendingFiles().length || uploading()) {
        <div class="chips" style="margin-bottom: 8px">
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
        <form (submit)="send($event, spaceKind() === 'personal')">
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
            (keydown)="onComposerKeydown($event, spaceKind() === 'personal')"
            (blur)="onComposerBlur()"
            (paste)="onComposerPaste($event)"
            [placeholder]="composerPlaceholder()"></textarea>
          <div class="composer-submit-group">
            @if (steerMode()) {
              @if (spaceKind() !== "personal") {
                <button hlmBtn variant="outline" size="sm" type="button" class="composer-lead-btn" [disabled]="sending()" (click)="sendAsChat($event)">
                  Chat
                </button>
              }
              <button hlmBtn variant="default" size="sm" type="submit" [disabled]="sending()">{{ sending() ? "…" : "Steer" }}</button>
            } @else {
              @if (spaceKind() !== "personal") {
                <button hlmBtn variant="outline" size="sm" type="button" class="composer-lead-btn" [disabled]="sending()" (click)="send($event, true)">
                  <span class="lead-full">Ask &#64;lead</span><span class="lead-short">&#64;lead</span>
                </button>
              }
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
      @if (error()) {
        <p class="error">{{ error() }}</p>
      }
      <p class="lbl composer-hint">Signed in as {{ myName() }} · Type <code>&#64;</code> mention · <code>/</code> skill · <code>#</code> file · Enter to {{ steerMode() ? "steer" : "send" }}</p>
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

  readonly typingChange = output<boolean>();
  readonly openSkills = output<void>();
  readonly activityChanged = output<void>();
  readonly uploaded = output<void>();
  readonly errorCleared = output<void>();
  readonly steered = output<{ taskId: string; steer: TaskSteer }>();

  protected readonly steerMode = computed(
    () =>
      Boolean(this.activeSteerTaskId()) &&
      this.pendingFiles().length === 0 &&
      !this.selectedSkill(),
  );
  protected readonly composerPlaceholder = computed(() => {
    if (this.steerMode()) {
      return "Steer the running agent (queues until next step)…";
    }
    return this.spaceKind() === "personal" ? "Ask your agent…" : "Message room…";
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
    effect(() => {
      this.spaceId();
      untracked(() => {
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

  /** Called by parent SpaceView on drag-drop onto the room. */
  async uploadFiles(files: File[], postDirectly: boolean) {
    const sid = this.spaceId();
    this.localError.set(undefined);
    this.errorCleared.emit();
    const skipped = Math.max(0, files.length - 5);
    this.uploading.set(true);
    try {
      for (const f of files.slice(0, 5)) {
        const uploaded = await api.uploadFile(sid, f, { postMessage: postDirectly });
        if (!postDirectly && this.spaceId() === sid) {
          this.pendingFiles.update((list) => [...list, uploaded]);
        }
      }
      if (this.spaceId() === sid) {
        this.uploaded.emit();
        if (skipped > 0) {
          this.localError.set(
            `Uploaded the first 5 files (${skipped} extra ${skipped === 1 ? "file was" : "files were"} skipped).`,
          );
        }
      }
    } catch (err) {
      if (this.spaceId() === sid) this.localError.set((err as Error).message);
    } finally {
      this.uploading.set(false);
    }
  }

  isAutocompleteOpen(): boolean {
    return this.acOpen();
  }

  dismissEscape(): boolean {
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
      await api.runSkill(sk.skill_id, {
        space_id: sid,
        values: this.skillValues(),
        extra_note: this.skillExtraNote(),
        artifact_ids: attIds,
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
      void this.uploadFiles(files, false);
    }
  }

  protected onFilePicked(e: Event) {
    const inp = e.target as HTMLInputElement;
    const files = Array.from(inp.files ?? []);
    inp.value = "";
    if (files.length) void this.uploadFiles(files, false);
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
    const staged = this.pendingFiles();
    if (!text && !staged.length) return;
    // Unified steering: when an agent run is active in this space, send from the main chat bar as a steer!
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
    // Pass2-M17: Guard sending BEFORE awaiting resolveSkill and lock target room id `sid`
    // so double-Enter never runs a skill twice and switching rooms mid-resolve never posts to the new room!
    this.sending.set(true);
    this.localError.set(undefined);
    this.errorCleared.emit();
    const attIds = staged.map((f) => f.artifact_id);
    const sentSet = new Set(attIds);
    try {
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
          });
          this.activityChanged.emit();
          if (this.spaceId() === sid) {
            this.draft.set("");
            this.typingChange.emit(false);
            if (sentSet.size > 0) {
              this.pendingFiles.update((list) => list.filter((f) => !sentSet.has(f.artifact_id)));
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
      const effectiveText = text || `Analyze ${staged.map((f) => f.name).join(", ")}`;
      if (ask || roleMention || attIds.length > 0) {
        await api.startRun(
          sid,
          roleMention ? effectiveText.slice(roleMention[0].length) || effectiveText : effectiveText,
          undefined,
          attIds,
          targetRole,
        );
        this.activityChanged.emit();
      } else {
        await api.post(sid, effectiveText);
        this.activityChanged.emit();
      }
      if (this.spaceId() === sid) {
        this.draft.set("");
        this.typingChange.emit(false);
        // Only remove the files that were actually sent, preserving any uploaded mid-request (L3).
        if (sentSet.size > 0) {
          this.pendingFiles.update((list) => list.filter((f) => !sentSet.has(f.artifact_id)));
        }
      }
    } catch (err) {
      if (this.spaceId() === sid) this.localError.set((err as Error).message);
    } finally {
      this.sending.set(false);
    }
  }
}
