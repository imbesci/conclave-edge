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
  ApiError,
  getCachedSpace,
  getCacheEpoch,
  invalidateSpaceCache,
  setCachedSpace,
  type Approval,
  type Artifact,
  type ChannelBinding,
  live,
  type LiveHandle,
  type Message,
  type Person,
  type PresenceViewer,
  type RoomMemory,
  type Skill,
  type Space,
  type SpaceDetail,
  type StreamDraft,
  type StreamEvent,
  type UploadedFile,
} from "./api";
import { ArtifactDrawerComponent } from "./artifact-drawer";
import {
  CitationDrawerComponent,
  type CitationTarget,
} from "./citation-drawer";
import { DiffDrawerComponent, type DiffFileJump, type DiffRequest } from "./diff-drawer";
import { LiveStreamCardComponent, MessageComponent, phaseOf, runState } from "./feed";
import { HlmBadgeDirective, HlmButtonDirective } from "./hlm";
import { LineageModalComponent } from "./lineage-modal";
import { AvatarComponent, formatBytes, IconComponent, nameOf } from "./ui";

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

const SCOPE: Record<string, [string, string]> = {
  personal: [
    "Your personal agent uses everything you're entitled to",
    "Nothing here reaches a room unless you share it, and sharing is checked first.",
  ],
  private: [
    "Agents here use data everyone in this room can access",
    "Anything only some of you can access stays out, and nobody is told what that is.",
  ],
  division: [
    "Agents here use data everyone in this space can access",
    "Set by the space's admission policy, so it stays the same as people come and go.",
  ],
};

@Component({
  selector: "conclave-task-row",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button class="row row-btn" type="button" (click)="m().task_id && open.emit(m().task_id!)">
      <span class="dot" [class]="phase()"></span>
      <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ m().body["prompt"] }}</span>
    </button>
  `,
})
export class TaskRowComponent {
  readonly m = input.required<Message>();
  readonly open = output<string>();
  private readonly run = runState(() => this.m().task_id, false);
  protected readonly phase = computed(() => phaseOf(this.run()));
}

@Component({
  selector: "conclave-aside",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AvatarComponent, HlmBadgeDirective, IconComponent, TaskRowComponent],
  host: {
    class: "aside",
    "[class.mobile-drawer-open]": "mobileOpen()",
    role: "complementary",
    "aria-label": "Space activity",
  },
  template: `
    @if (mobileOpen()) {
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--line)">
        <b style="font-size: 14px">Room details</b>
        <button class="btn small" type="button" aria-label="Close room details" (click)="closeMobile.emit()">×</button>
      </div>
    }
    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px">
      <h2 style="margin: 0; display: flex; align-items: center; gap: 6px">
        <conclave-icon name="pin" [size]="12" />Pinned context
      </h2>
      <button class="link-btn" type="button" style="font-size: 11.5px" (click)="addingPin.set(!addingPin())">
        {{ addingPin() ? "Cancel" : "+ Pin note" }}
      </button>
    </div>
    @if (addingPin()) {
      <form class="mem-card" style="gap: 6px" (submit)="submitPin($event)">
        <input style="height: 30px; border: 1px solid var(--line-strong); border-radius: 6px; padding: 0 8px; font: inherit; font-size: 12px; background: var(--card); color: var(--text)"
          [value]="pinTitle()" (input)="pinTitle.set($any($event.target).value)" placeholder="Short title (e.g. Base case)" />
        <textarea rows="2" style="border: 1px solid var(--line-strong); border-radius: 6px; padding: 6px 8px; font: inherit; font-size: 12px; background: var(--card); color: var(--text); resize: vertical"
          [value]="pinBody()" (input)="pinBody.set($any($event.target).value)" placeholder="Deal convention or assumption inherited by agents…" required></textarea>
        <div style="display: flex; justify-content: flex-end; gap: 6px">
          <button class="btn primary small" type="submit" [disabled]="!pinBody().trim()">Pin</button>
        </div>
      </form>
    }
    @if (!memoriesLoaded() && !memories().length) {
      <div class="skel skel-row" aria-hidden="true"></div>
      <div class="skel skel-row" style="width: 82%" aria-hidden="true"></div>
    } @else {
    @for (mem of memories(); track mem.memory_id) {
      <div class="mem-card">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px">
          <b style="font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">
            {{ mem.title || "Pinned note" }}
          </b>
          <button class="link-btn" type="button" style="font-size: 11px; color: var(--muted-text)"
            title="Unpin from room context" (click)="unpinMemory.emit(mem.memory_id)">×</button>
        </div>
        <div class="mem-body">{{ mem.body }}</div>
        <div class="lbl" style="font-size: 11px; display: flex; justify-content: space-between; gap: 6px; flex-wrap: wrap">
          <span>{{ mem.created_by_name || mem.created_by }} · e{{ mem.epoch }}</span>
          @if (mem.agent_visible === false) {
            <span style="color: var(--warn-ink)" title="Pinned before a newer room member joined; hidden from newer members and agents">Pre-join</span>
          } @else if (mem.label_ids.length) {
            <span>{{ mem.label_ids.length }} label{{ mem.label_ids.length === 1 ? "" : "s" }}</span>
          }
        </div>
      </div>
    } @empty {
      <div class="empty">Pin key answers or assumptions so agents inherit them automatically.</div>
    }
    }

    <h2>Room tasks</h2>
    @for (m of tasks(); track m.message_id) {
      <conclave-task-row [m]="m" (open)="openTask.emit($event)" />
    } @empty {
      <div class="empty">No tasks yet.</div>
    }
    @if (waitingApprovals().length) {
      <h2>Waiting on someone</h2>
      @for (ap of waitingApprovals(); track ap.message_id) {
        <div class="row">
          <span>{{ ap.body["action"] ?? "Action" }} · waiting on {{ ap.body["approver"] === me() ? "you" : approverName(ap.body["approver"]) }}</span>
        </div>
      }
    }
    <div style="display: flex; align-items: center; justify-content: space-between; margin: 20px 0 8px">
      <h2 style="margin: 0">Files &amp; Artifacts</h2>
      @if (files().length >= 2) {
        <button class="link-btn" type="button" style="font-size: 11.5px; display: inline-flex; align-items: center; gap: 4px"
          (click)="comparingFiles.set(!comparingFiles())">
          <conclave-icon name="compare" [size]="12" />{{ comparingFiles() ? "Close" : "Compare…" }}
        </button>
      }
    </div>
    @if (comparingFiles() && files().length >= 2) {
      <form class="mem-card" style="gap: 6px" (submit)="submitCompare($event)">
        <select class="field-select" style="height: 30px; font-size: 12px" aria-label="Left artifact" (change)="cmpLeft.set($any($event.target).value)">
          @for (f of files(); track f.artifact_id) {
            <option [value]="f.artifact_id" [selected]="f.artifact_id === cmpLeft()">{{ f.title || f.name }} (v{{ f.version ?? 1 }})</option>
          }
        </select>
        <select class="field-select" style="height: 30px; font-size: 12px" aria-label="Right artifact" (change)="cmpRight.set($any($event.target).value)">
          @for (f of files(); track f.artifact_id) {
            <option [value]="f.artifact_id" [selected]="f.artifact_id === cmpRight()">{{ f.title || f.name }} (v{{ f.version ?? 1 }})</option>
          }
        </select>
        <button class="btn primary small" type="submit" [disabled]="!cmpLeft() || !cmpRight() || cmpLeft() === cmpRight()">
          Compare versions
        </button>
      </form>
    }
    @if (!filesLoaded() && !files().length) {
      <div class="skel skel-row" aria-hidden="true"></div>
      <div class="skel skel-row" style="width: 78%" aria-hidden="true"></div>
    } @else {
    @for (f of files(); track f.artifact_id) {
      <div class="row">
        <button class="link-btn" type="button" style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); display: inline-flex; align-items: center; gap: 6px"
          (click)="preview.emit(f.artifact_id)" [title]="(f.title || f.name) + ' · ' + (f.render_mode || f.kind)">
          <span class="art-mini-tag">{{ (f.render_mode || f.kind).slice(0, 4).toUpperCase() }}</span>
          <span style="overflow: hidden; text-overflow: ellipsis">{{ f.title || f.name }}</span>
          @if ((f.version ?? 1) > 1) {
            <span class="lbl">v{{ f.version }}</span>
          }
        </button>
        <button class="btn small" type="button" title="Download" (click)="download(f)">↓</button>
      </div>
    } @empty {
      <div class="empty">Drop PDF, Word, Excel, PowerPoint, or CSV files here, or generate interactive charts.</div>
    }
    }
    <h2>Sandbox</h2>
    <div style="font-size: 13px; color: var(--soft); padding: 0 10px; line-height: 1.6">
      Ready · {{ files().length }} {{ files().length === 1 ? "file" : "files" }}<br />
      <span class="lbl">Shared by this space's agents · no network</span>
    </div>
    @if (space().kind === "private") {
      <h2>What changed</h2>
      <p style="margin: 0; padding: 0 10px; font-size: 13px; line-height: 1.55; color: var(--soft)">
        When people join or leave, agents start a new context for the people now in the room. Nobody is told what anyone else can or can't see.
      </p>
    }
    <h2>People</h2>
    @if (!space().people.length && !peopleLoaded()) {
      <div class="skel skel-row" aria-hidden="true"></div>
      <div class="skel skel-row" style="width: 70%" aria-hidden="true"></div>
    } @else {
    @for (p of space().people; track p.principal_id) {
      <div class="row">
        <span class="av-wrap" [class.online]="onlineSet().has(p.principal_id)">
          <conclave-avatar [pid]="p.principal_id" [name]="p.display_name" />
          @if (onlineSet().has(p.principal_id)) {
            <span class="presence-dot" title="Viewing now"></span>
          }
        </span>
        <span style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">
          {{ p.display_name }}{{ p.principal_id === me() ? " (you)" : "" }}
        </span>
        @if (onlineSet().has(p.principal_id)) {
          <span hlmBadge variant="success">Live</span>
        }
      </div>
    }
    }
    @if (mobileOpen() && space().kind !== "personal") {
      <div style="margin-top: 20px; padding-top: 12px; border-top: 1px solid var(--line)">
        <button class="btn small" type="button" style="width: 100%; border-color: var(--alert-line); color: var(--alert-ink)"
          (click)="leaveRoom.emit()">
          Leave {{ space().kind === "division" ? "space" : "room" }}
        </button>
      </div>
    }
  `,
})
export class AsideComponent {
  readonly space = input.required<SpaceDetail>();
  readonly messages = input.required<Message[]>();
  readonly files = input.required<Artifact[]>();
  readonly memories = input<RoomMemory[]>([]);
  readonly filesLoaded = input<boolean>(true);
  readonly memoriesLoaded = input<boolean>(true);
  readonly peopleLoaded = input<boolean>(true);
  readonly presence = input<PresenceViewer[]>([]);
  readonly approvals = input<Approval[]>([]);
  readonly me = input.required<string>();
  readonly mobileOpen = input<boolean>(false);
  readonly closeMobile = output<void>();
  readonly leaveRoom = output<void>();
  readonly openTask = output<string>();
  readonly preview = output<string>();
  readonly addMemory = output<{ title: string; body: string }>();
  readonly unpinMemory = output<string>();
  readonly compareFiles = output<{ leftId: string; rightId: string }>();

  protected readonly addingPin = signal(false);
  protected readonly pinTitle = signal("");
  protected readonly pinBody = signal("");
  protected readonly comparingFiles = signal(false);
  protected readonly cmpLeft = signal("");
  protected readonly cmpRight = signal("");

  protected readonly onlineSet = computed(() => new Set(this.presence().map((v) => v.principal_id)));
  protected readonly tasks = computed(() =>
    this.messages()
      .filter((m) => m.kind === "task")
      .slice(-8)
      .reverse(),
  );
  // Only show still-pending approvals in "Waiting on someone" (N9).
  protected readonly waitingApprovals = computed(() => {
    const pendingMine = new Set(this.approvals().map((a) => a.approval_id));
    return this.messages()
      .filter(
        (m) =>
          m.kind === "approval" &&
          (m.body["approver"] !== this.me() ||
            pendingMine.has(m.body["approval_id"])),
      )
      .slice(-4)
      .reverse();
  });

  constructor() {
    effect(() => {
      const all = this.files();
      if (all.length >= 2) {
        if (!all.some((u) => u.artifact_id === this.cmpLeft())) {
          this.cmpLeft.set(all[1]!.artifact_id);
        }
        if (!all.some((u) => u.artifact_id === this.cmpRight())) {
          this.cmpRight.set(all[0]!.artifact_id);
        }
      }
    });
  }

  protected approverName(id: string) {
    return nameOf(this.space().people, id);
  }

  protected download(f: Artifact) {
    void api.download(f).catch(() => undefined);
  }

  protected submitPin(e: Event) {
    e.preventDefault();
    const b = this.pinBody().trim();
    if (!b) return;
    this.addMemory.emit({ title: this.pinTitle().trim(), body: b });
    this.pinTitle.set("");
    this.pinBody.set("");
    this.addingPin.set(false);
  }

  protected submitCompare(e: Event) {
    e.preventDefault();
    if (!this.cmpLeft() || !this.cmpRight() || this.cmpLeft() === this.cmpRight()) return;
    this.compareFiles.emit({ leftId: this.cmpLeft(), rightId: this.cmpRight() });
    this.comparingFiles.set(false);
  }
}

@Component({
  selector: "conclave-space",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ArtifactDrawerComponent,
    AvatarComponent,
    CitationDrawerComponent,
    DiffDrawerComponent,
    HlmBadgeDirective,
    HlmButtonDirective,
    IconComponent,
    LineageModalComponent,
    LiveStreamCardComponent,
    MessageComponent,
    AsideComponent,
  ],
  host: {
    style: "display: contents",
    "(window:keydown.escape)": "onEscape($event)",
    "(window:resize)": "onWindowResize()",
  },
  template: `
    @if (viewSpace(); as s) {
      <main class="main drop-host"
        (dragenter)="onDragEnter($event)"
        (dragover)="onDragOver($event)"
        (dragleave)="onDragLeave($event)"
        (drop)="onDrop($event)">
        @if (revalidating()) {
          <div class="top-progress" aria-hidden="true"></div>
        }
        @if (dragActive()) {
          <div class="drop-overlay" aria-live="polite">
            <div class="drop-box">
              <conclave-icon name="upload" color="var(--brand-accent)" [size]="28" />
              <b>Drop files to share with {{ s.kind === "personal" ? "your workspace" : s.name }}</b>
              <span class="lbl">PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, Markdown, TXT, or JSON · up to 15 MB</span>
            </div>
          </div>
        }
        <header class="head">
          <button class="mobile-menu-btn" type="button" aria-label="Open spaces menu" (click)="mobileAsideOpen.set(false); openNav.emit()">
            <conclave-icon name="menu" [size]="16" />
            @if (pendingCount() > 0) {
              <span class="menu-unread-dot"></span>
            }
          </button>
          <div style="min-width: 0; flex: 1">
            @if (renamingPersonal() && s.kind === "personal") {
              <form style="display: flex; align-items: center; gap: 6px" (submit)="savePersonalRename($event)">
                <input #personalRenameInput class="session-rename-input" style="max-width: 300px; height: 28px; font-size: 14px"
                  [value]="renameDraft()" (input)="renameDraft.set($any($event.target).value)"
                  (keydown.escape)="cancelPersonalRename()" (blur)="commitPersonalRenameOnBlur()" aria-label="Session title" />
                <button hlmBtn variant="default" size="sm" type="submit" (mousedown)="$event.preventDefault()">Save</button>
                <button hlmBtn variant="ghost" size="sm" type="button" (mousedown)="$event.preventDefault()" (click)="cancelPersonalRename()">Cancel</button>
              </form>
            } @else {
              <div style="display: flex; align-items: center; gap: 5px; min-width: 0">
                <h1 style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">
                  {{ s.kind === "division" ? "# " + s.name : s.name }}
                </h1>
                @if (s.kind === "personal") {
                  <button class="session-act-btn" type="button" title="Rename session" aria-label="Rename session"
                    (click)="startPersonalRename(s.name)">
                    <conclave-icon name="edit" [size]="12" />
                  </button>
                }
                @if (s.kind !== "personal") {
                  <button class="scope-toggle-btn" type="button"
                    [attr.aria-expanded]="scopeExpanded()"
                    aria-label="Room data scope info"
                    [title]="scope()[0]"
                    (click)="scopeExpanded.set(!scopeExpanded())">
                    <conclave-icon name="shield" [size]="13" color="var(--muted-text)" />
                  </button>
                }
              </div>
            }
            <div class="lbl head-sub" [class.head-sub-personal]="s.kind === 'personal'" style="margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">
              {{ kindLabel() }}
              @if (s.people.length) {
                · {{ s.people.length }} {{ s.people.length === 1 ? "person" : "people" }}
              }
              @if (s.kind !== "personal") { · e{{ s.current_epoch }} }
              @for (b of activeBindings(); track b.binding_id) {
                <span hlmBadge variant="success" class="ml-1.5">
                  {{ b.provider === "teams" ? "Teams" : "Slack" }} · {{ b.external_channel_name || b.external_channel_id }}
                </span>
              }
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 5px; flex: none">
            @if (presence().length > 0 && s.kind !== "personal") {
              <span hlmBadge variant="success" title="Active viewers in this room right now">
                <span class="dot done"></span>{{ presence().length }}
              </span>
            }
            <div class="head-avatars">
              @for (p of s.people.slice(0, 6); track p.principal_id) {
                <span class="av-wrap" [class.online]="onlineSet().has(p.principal_id)"
                  [title]="p.display_name + (onlineSet().has(p.principal_id) ? ' · viewing now' : '')">
                  <conclave-avatar [pid]="p.principal_id" [name]="p.display_name" />
                  @if (onlineSet().has(p.principal_id)) {
                    <span class="presence-dot"></span>
                  }
                </span>
              }
            </div>
            @if (s.kind === "private") {
              <button hlmBtn variant="outline" size="sm" type="button" (click)="inviting.set(true)">Invite</button>
            }
            @if (s.kind !== "personal") {
              <button hlmBtn variant="ghost" size="sm" type="button" class="head-leave-btn" (click)="leave()">Leave</button>
            }
            <button hlmBtn variant="ghost" size="sm" type="button" class="aside-toggle-btn"
              aria-label="Toggle room details, pins, files, and people" (click)="mobileAsideOpen.set(!mobileAsideOpen())">
              <conclave-icon name="info" [size]="16" /><span class="aside-toggle-label">Details</span>
            </button>
          </div>
        </header>
        @if (s.kind !== "personal") {
          <div class="scope" [class.scope-expanded]="scopeExpanded()"
            role="note" (click)="scopeExpanded.set(!scopeExpanded())">
            <b>
              <conclave-icon name="shield" />
              <span style="min-width: 0; flex: 1">{{ scope()[0] }}</span>
              <conclave-icon class="scope-chevron" name="chevron-down" [size]="14" />
            </b>
            <p>{{ scope()[1] }}</p>
          </div>
        }
        @if (loadError(); as lerr) {
          <div class="alert-box" role="alert" style="margin: 8px 22px 0; display: flex; align-items: center; justify-content: space-between; gap: 10px">
            <span>{{ lerr }}</span>
            <button hlmBtn variant="outline" size="sm" type="button" (click)="retryLoad()">Retry</button>
          </div>
        }
        @if (pendingBridgeLinks().length) {
          <div class="safe-note" style="margin: 0 24px 8px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px">
            @for (lnk of pendingBridgeLinks(); track lnk.bindingId + ':' + lnk.extId) {
              <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; width: 100%; justify-content: space-between">
                <span>
                  Confirm your <b>{{ lnk.provider === "teams" ? "Teams" : "Slack" }}</b> channel link
                  (<span class="mono">{{ lnk.extId }}</span> on {{ lnk.channel }}) to enable interactive cards.
                </span>
                <button class="btn primary small" type="button" (click)="confirmBridgeLink(lnk.bindingId, lnk.extId)">
                  Confirm my link
                </button>
              </div>
            }
          </div>
        }
        <section class="feed" aria-label="Conversation" #feed>
          @if (!messagesLoaded() && !messages().length && !activeStreams().length) {
            <div style="display: flex; flex-direction: column; gap: 12px" aria-busy="true" aria-label="Loading conversation">
              <div class="skel-msg">
                <span class="skel skel-circle" style="width: 24px; height: 24px"></span>
                <div style="flex: 1; display: flex; flex-direction: column; gap: 6px">
                  <span class="skel" style="height: 11px; width: 120px"></span>
                  <span class="skel" style="height: 13px; width: 64%"></span>
                </div>
              </div>
              <div class="skel-card">
                <span class="skel" style="height: 11px; width: 140px"></span>
                <span class="skel" style="height: 13px; width: 92%"></span>
                <span class="skel" style="height: 13px; width: 84%"></span>
                <span class="skel" style="height: 13px; width: 52%"></span>
              </div>
              <div class="skel-msg">
                <span class="skel skel-circle" style="width: 24px; height: 24px"></span>
                <div style="flex: 1; display: flex; flex-direction: column; gap: 6px">
                  <span class="skel" style="height: 11px; width: 100px"></span>
                  <span class="skel" style="height: 13px; width: 48%"></span>
                </div>
              </div>
            </div>
          } @else {
          @for (m of messages(); track m.message_id) {
            <conclave-message [m]="m" [people]="s.people" [me]="me()" [approvals]="approvals()" [files]="files()"
              [spaceKind]="s.kind" (openTask)="openTask.emit($event)" (share)="openShare($event)"
              (pin)="pinMessage($event)" (compareRuns)="openPlaybookDiff($event)"
              (openThread)="openThread($event)" (openLineage)="lineageMsgId.set($event)"
              (inspectCitation)="openCitation($event)" (previewFile)="openFilePreview($event)"
              (rerun)="rerunQuestion($event)" />
          } @empty {
            @if (!activeStreams().length) {
              <div class="empty">
                {{ s.kind === "personal" ? "Ask your personal agent anything, or drop a PDF/Excel file here." : "Nothing here yet. Ask @lead something, drop a file, or say hello." }}
              </div>
            }
          }
          }
          @for (st of activeStreams(); track st.task_id) {
            <conclave-stream-card [draft]="st" (openTask)="openTask.emit($event)" />
          }
        </section>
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
            <form (submit)="send($event, s.kind === 'personal')">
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
                (keydown)="onComposerKeydown($event, s.kind === 'personal')"
                (blur)="onComposerBlur()"
                (paste)="onComposerPaste($event)"
                [placeholder]="s.kind === 'personal' ? 'Ask your agent…' : 'Message room…'"></textarea>
              <div class="composer-submit-group">
                @if (s.kind !== "personal") {
                  <button hlmBtn variant="outline" size="sm" type="button" class="composer-lead-btn" [disabled]="sending()" (click)="send($event, true)">
                    <span class="lead-full">Ask &#64;lead</span><span class="lead-short">&#64;lead</span>
                  </button>
                }
                <button hlmBtn variant="default" size="sm" type="submit" [disabled]="sending()">{{ sending() ? "…" : "Send" }}</button>
              </div>
            </form>
          </div>
          @if (error()) {
            <p class="error">{{ error() }}</p>
          }
          <p class="lbl composer-hint">Signed in as {{ myName() }} · Type <code>&#64;</code> mention · <code>/</code> skill · <code>#</code> file · Enter to send</p>
        </div>
      </main>

      @if (inspecting(); as cite) {
        @defer {
          <conclave-citation-drawer [target]="cite" (closed)="inspecting.set(undefined)"
            (openLineage)="inspecting.set(undefined); lineageArtifactId.set(undefined); lineageMsgId.set($event)" />
        } @loading {
          <aside class="drawer"><div class="lbl" style="padding: 20px">Loading citation…</div></aside>
        } @error {
          <aside class="drawer"><div style="padding: 20px; display: flex; flex-direction: column; gap: 8px">
            <span class="error">Couldn't load citation drawer.</span>
            <button hlmBtn variant="outline" size="sm" type="button" (click)="reloadPage()">Reload page</button>
          </div></aside>
        }
      } @else if (previewingFileId(); as artId) {
        @defer (when previewingFileId(); prefetch on idle) {
          <conclave-artifact-drawer
            #artDrawer
            [spaceId]="spaceId()"
            [artifactId]="artId"
            [targetPage]="previewTargetPage()"
            [allFiles]="files()"
            [escapeDisabled]="!!(diffRequest() || lineageMsgId() || lineageArtifactId())"
            (closed)="closeFilePreview()"
            (selectArtifact)="openFilePreview($event)"
            (compareVersions)="openFilesDiff($event)"
            (openLineage)="lineageMsgId.set(undefined); lineageArtifactId.set($event)"
            (openInSandbox)="stageArtifactForSandbox($event)"
            (revised)="load()" />
        } @loading {
          <aside class="drawer artifact-drawer">
            <div class="lbl" style="padding: 20px; display: flex; align-items: center; gap: 8px">
              <span class="dot running"></span> Loading Artifact Drawer…
            </div>
          </aside>
        } @error {
          <aside class="drawer artifact-drawer"><div style="padding: 20px; display: flex; flex-direction: column; gap: 8px">
            <span class="error">Couldn't load Artifact Drawer.</span>
            <div style="display: flex; gap: 8px">
              <button hlmBtn variant="outline" size="sm" type="button" (click)="reloadPage()">Reload page</button>
              <button hlmBtn variant="ghost" size="sm" type="button" (click)="previewingFileId.set(undefined)">Close</button>
            </div>
          </div></aside>
        }
      } @else if (sharing(); as msg) {
        <aside class="drawer" role="dialog" aria-label="Share to a room">
          <div style="display: flex; justify-content: space-between; align-items: center">
            <h2 style="margin: 0; font-size: 17px; font-weight: 600">Share to a room</h2>
            <button class="btn small" type="button" aria-label="Close" (click)="closeShare()">×</button>
          </div>
          <fieldset style="border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px">
            <legend class="lbl" style="margin-bottom: 8px">Choose where it goes</legend>
            @for (sp of shareTargets(); track sp.space_id) {
              <label class="opt" [class.selected]="shareTargetId() === sp.space_id">
                <input type="radio" name="shareTarget" [checked]="shareTargetId() === sp.space_id"
                  (change)="shareTargetId.set(sp.space_id); shareBlocked.set(undefined); shareDone.set(false)" />
                {{ sp.kind === "division" ? "# " + sp.name : sp.name }}
              </label>
            } @empty {
              <div class="empty">Join or start a room to share into.</div>
            }
          </fieldset>

          @if (shareBlocked(); as blk) {
            <div class="alert-box" role="alert">
              <div style="font-weight: 600; font-size: 14px">Can't share this to {{ targetName() }}</div>
              <div style="font-size: 14px; margin-top: 6px; line-height: 1.5">{{ blk.reason }}</div>
            </div>
            @if (blk.prompt) {
              <div style="padding: 14px 16px; border-radius: 10px; background: var(--bg); font-size: 14px; line-height: 1.5">
                <div style="font-weight: 600">Ask in the room instead</div>
                <div style="margin-top: 6px; color: var(--soft)">
                  Your question runs again with the room's agents, using only data everyone there can access. The answer may be narrower.
                </div>
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 8px">
                <button class="btn primary" type="button" (click)="askInTargetRoom(blk.prompt)">Ask in {{ targetName() }}</button>
                <button class="btn" type="button" (click)="openReleaseForm(msg)">Request compliance release</button>
              </div>
            } @else {
              <button class="btn" type="button" (click)="openReleaseForm(msg)">Request compliance release</button>
            }
            @if (releaseOpen()) {
              <form style="display: flex; flex-direction: column; gap: 10px; padding-top: 8px; border-top: 1px solid var(--line)"
                (submit)="submitRelease($event, msg)">
                <label class="field">
                  Redacted draft (remove restricted specifics)
                  <textarea rows="4" class="field-area"
                    [value]="releaseDraft()" (input)="releaseDraft.set($any($event.target).value)"></textarea>
                </label>
                <label class="field">
                  Justification for Compliance
                  <input [value]="releaseJust()" (input)="releaseJust.set($any($event.target).value)" placeholder="e.g. Anonymized aggregate for committee" />
                </label>
                @if (releaseStatus()) {
                  <div class="safe-note" style="margin: 0">{{ releaseStatus() }}</div>
                }
                @if (releaseError()) {
                  <div class="alert-box">{{ releaseError() }}</div>
                }
                <button class="btn primary small" type="submit" [disabled]="!releaseDraft().trim() || !releaseJust().trim()">
                  Submit to Compliance
                </button>
              </form>
            }
          } @else if (shareDone()) {
            <div class="safe-note">Shared to {{ targetName() }}.</div>
            <div style="display: flex; gap: 8px">
              <button class="btn primary" type="button" (click)="openSpace.emit(shareTargetId()!); closeShare()">Open {{ targetName() }}</button>
              <button class="btn" type="button" (click)="closeShare()">Done</button>
            </div>
          } @else {
            <div style="display: flex; gap: 8px">
              <button class="btn primary" type="button" [disabled]="!shareTargetId() || shareBusy()" (click)="submitShare(msg)">Share</button>
              <button class="btn" type="button" (click)="closeShare()">Cancel</button>
            </div>
          }
          <p class="lbl" style="margin: 4px 0 0; line-height: 1.5">
            A blocked share never names the person or the source, so it reveals nothing about anyone's access.
          </p>
        </aside>
      } @else if (threadRoot(); as root) {
        <aside class="drawer" aria-label="Thread">
          <div style="display: flex; justify-content: space-between; align-items: center">
            <h2 style="margin: 0; font-size: 15px; font-weight: 600">Thread</h2>
            <button class="btn small" type="button" aria-label="Close thread" (click)="threadRoot.set(undefined)">×</button>
          </div>
          <div style="font-size: 14px; padding-bottom: 10px; border-bottom: 1px solid var(--line)">
            {{ root.body["text"] }}
          </div>
          <div style="flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 12px">
            @for (r of threadReplies(); track r.message_id) {
              <conclave-message [m]="r" [people]="s.people" [me]="me()" [approvals]="approvals()" [files]="files()"
                [spaceKind]="s.kind" [inThread]="true" (openTask)="openTask.emit($event)"
                (pin)="pinMessage($event)" (compareRuns)="openPlaybookDiff($event)"
                (inspectCitation)="openCitation($event)" (openLineage)="lineageMsgId.set($event)" />
            } @empty {
              <div class="empty">No replies yet.</div>
            }
          </div>
          <div style="padding: 12px 14px; border-radius: 10px; background: var(--bg); font-size: 13px; line-height: 1.5">
            <div style="font-weight: 600; font-size: 14px">Continue with fewer people</div>
            <div style="margin-top: 4px; color: var(--soft)">
              Start a private room from this thread. Its agents start fresh with data the room's members can all access.
            </div>
            <button class="btn small" type="button" style="margin-top: 10px" (click)="startRoom.emit()">Start a room from thread</button>
          </div>
          <form style="display: flex; gap: 8px" (submit)="sendReply($event)">
            <label class="sr-only" for="rep">Reply in thread</label>
            <input id="rep" style="flex: 1; height: 40px; border: 1px solid var(--line-strong); border-radius: 8px; padding: 0 12px; font: inherit; font-size: 14px"
              [value]="replyDraft()" (input)="replyDraft.set($any($event.target).value)" placeholder="Reply in thread (type @lead to ask)" />
            <button class="btn primary small" type="submit">Send</button>
          </form>
        </aside>
      } @else {
        @if (mobileAsideOpen()) {
          <div class="mobile-aside-scrim" (click)="mobileAsideOpen.set(false)" aria-hidden="true"></div>
        }
        <conclave-aside [space]="s" [messages]="messages()" [files]="files()" [memories]="memories()"
          [filesLoaded]="filesLoaded()" [memoriesLoaded]="memoriesLoaded()" [peopleLoaded]="peopleLoaded()"
          [presence]="presence()" [approvals]="approvals()" [me]="me()"
          [mobileOpen]="mobileAsideOpen()" (closeMobile)="mobileAsideOpen.set(false)"
          (leaveRoom)="mobileAsideOpen.set(false); leave()"
          (openTask)="mobileAsideOpen.set(false); openTask.emit($event)"
          (preview)="mobileAsideOpen.set(false); openFilePreview($event)"
          (addMemory)="createManualMemory($event)" (unpinMemory)="removeMemory($event)"
          (compareFiles)="mobileAsideOpen.set(false); openFilesDiff($event)" />
      }

      @if (inviting()) {
        <div class="overlay" role="dialog" aria-modal="true" aria-label="Invite people" (click)="inviting.set(false)">
          <div class="dialog" (click)="$event.stopPropagation()">
            <h2>Invite to {{ s.name }}</h2>
            <label class="field">
              Find person
              <input [value]="inviteQ()" (input)="inviteQ.set($any($event.target).value)" placeholder="Search by name" autofocus />
            </label>
            <div class="pick">
              @for (p of inviteMatches(); track p.principal_id) {
                <div class="person-row" [class.blocked]="inviteChecks()[p.principal_id]?.allowed === false">
                  <conclave-avatar [pid]="p.principal_id" [name]="p.display_name" />
                  <span style="flex: 1">{{ p.display_name }}</span>
                  @if (inviteChecks()[p.principal_id]?.allowed === false) {
                    <button class="btn small" type="button" style="border-color: var(--alert-line); color: var(--alert-ink)"
                      (click)="wcCandidate.set(p)">Request wall-crossing</button>
                  } @else {
                    <button class="btn small" type="button" (click)="addMember(p.principal_id)">Add</button>
                  }
                </div>
              }
            </div>
            @if (wcCandidate(); as cand) {
              <form style="display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 10px; background: var(--bg)"
                (submit)="submitWallCrossing($event, cand.principal_id)">
                <div style="font-size: 13px; font-weight: 600">Request wall-crossing for {{ cand.display_name }}</div>
                <label class="field">
                  Business purpose
                  <input [value]="wcPurpose()" (input)="wcPurpose.set($any($event.target).value)" placeholder="e.g. Q4 credit committee diligence" />
                </label>
                <label class="field">
                  Window (hours)
                  <input type="number" min="1" max="720" [value]="wcHours()" (input)="wcHours.set(+$any($event.target).value || 72)" />
                </label>
                <div style="display: flex; gap: 8px">
                  <button class="btn primary small" type="submit" [disabled]="!wcPurpose().trim()">Submit to Compliance</button>
                  <button class="btn small" type="button" (click)="wcCandidate.set(undefined)">Cancel</button>
                </div>
              </form>
            }
            @if (wcNotice()) {
              <div class="safe-note" style="margin: 0">{{ wcNotice() }}</div>
            }
            @if (inviteError()) {
              <div class="alert-box" role="alert">{{ inviteError() }}</div>
            }
            <p class="lbl">
              Conclave never previews how adding someone changes what agents can use. Adding someone starts a new epoch.
            </p>
            <div class="actions">
              <button class="btn" type="button" (click)="inviting.set(false)">Close</button>
            </div>
          </div>
        </div>
      }
      @if (lineageMsgId() || lineageArtifactId()) {
        @defer {
          <conclave-lineage-modal [messageId]="lineageMsgId()" [artifactId]="lineageArtifactId()"
            (closed)="lineageMsgId.set(undefined); lineageArtifactId.set(undefined)" />
        } @error {
          <div class="overlay" (click)="lineageMsgId.set(undefined); lineageArtifactId.set(undefined)">
            <div class="dialog" (click)="$event.stopPropagation()">
              <p class="error">Couldn't load lineage view.</p>
              <div class="actions"><button hlmBtn variant="outline" size="sm" type="button" (click)="reloadPage()">Reload page</button></div>
            </div>
          </div>
        }
      }
      @if (diffRequest(); as dreq) {
        @defer {
          <conclave-diff-drawer [request]="dreq" (closed)="diffRequest.set(undefined)"
            (openFile)="openFilePreview($event)"
            (inspectCitation)="openCitation($event)" />
        } @error {
          <aside class="drawer"><div style="padding: 20px; display: flex; flex-direction: column; gap: 8px">
            <span class="error">Couldn't load diff viewer.</span>
            <button hlmBtn variant="outline" size="sm" type="button" (click)="reloadPage()">Reload page</button>
          </div></aside>
        }
      }
    } @else {
      <main class="main">
        <div class="top-progress" aria-hidden="true"></div>
        <header class="head">
          <div style="display: flex; flex-direction: column; gap: 6px; width: 240px">
            <span class="skel" style="height: 16px; width: 70%"></span>
            <span class="skel" style="height: 11px; width: 45%"></span>
          </div>
        </header>
        <section class="feed">
          <div class="skel-card">
            <span class="skel" style="height: 12px; width: 35%"></span>
            <span class="skel" style="height: 13px; width: 88%"></span>
            <span class="skel" style="height: 13px; width: 62%"></span>
          </div>
        </section>
      </main>
    }
  `,
})
export class SpaceViewComponent {
  readonly spaceId = input.required<string>();
  readonly me = input.required<string>();
  readonly allSpaces = input<Space[]>([]);
  readonly pendingCount = input<number>(0);
  readonly openNav = output<void>();
  readonly left = output<void>();
  readonly authExpired = output<void>();
  readonly openTask = output<string>();
  readonly openSpace = output<string>();
  readonly startRoom = output<void>();
  readonly openSkills = output<void>();
  readonly activityChanged = output<void>();

  protected readonly scopeExpanded = signal(false);

  protected readonly space = signal<SpaceDetail | undefined>(undefined);
  /** Frame-0 room chrome: immediately resolves from SWR cache or sidebar Space summary so room switches never flash blank,
   * and reacts immediately when a session is renamed from the sidebar (LOW-3). */
  protected readonly viewSpace = computed<SpaceDetail | undefined>(() => {
    const loaded = this.space();
    const summary = this.allSpaces().find((s) => s.space_id === this.spaceId());
    if (loaded && loaded.space_id === this.spaceId()) {
      return summary && summary.name !== loaded.name
        ? { ...loaded, name: summary.name }
        : loaded;
    }
    if (!summary) return undefined;
    return { ...summary, members: [], people: [] };
  });
  protected readonly messagesLoaded = signal(false);
  protected readonly filesLoaded = signal(false);
  protected readonly memoriesLoaded = signal(false);
  protected readonly peopleLoaded = signal(false);
  protected readonly revalidating = computed(
    () => !this.messagesLoaded() || !this.peopleLoaded(),
  );
  protected readonly renamingPersonal = signal(false);
  protected readonly renameDraft = signal("");
  private personalRenameOriginal = "";
  private personalRenameCancelled = false;
  protected readonly loadError = signal<string | undefined>(undefined);
  protected readonly messages = signal<Message[]>([]);
  protected readonly approvals = signal<Approval[]>([]);
  protected readonly files = signal<Artifact[]>([]);
  protected readonly memories = signal<RoomMemory[]>([]);
  protected readonly skills = signal<Skill[]>([]);
  protected readonly presence = signal<PresenceViewer[]>([]);
  protected readonly typers = signal<PresenceViewer[]>([]);
  protected readonly bindings = signal<ChannelBinding[]>([]);
  protected readonly onlineSet = computed(() => new Set(this.presence().map((v) => v.principal_id)));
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

  // Diff viewer & inline skill runner state
  protected readonly diffRequest = signal<DiffRequest | undefined>(undefined);
  protected readonly selectedSkill = signal<Skill | undefined>(undefined);
  protected readonly skillValues = signal<Record<string, string>>({});
  protected readonly skillExtraNote = signal("");
  protected readonly mobileAsideOpen = signal(false);
  protected readonly previewTargetPage = signal<number | undefined>(undefined);

  // Composer @ / / / # autocomplete state
  protected readonly cursorPos = signal(0);
  protected readonly acDismissed = signal(false);
  protected readonly acIndex = signal(0);
  private liveHandle?: LiveHandle;
  private wsEpoch = 0;
  private wsMessages = new Map<string, Message>();
  private rapid4401Count = 0;
  private last4401At = 0;
  private reconnect4401Timer?: number;
  private typingIdleTimer?: number;
  private lastTypingPush = 0;

  protected readonly acOpen = computed(() => {
    const trig = this.acTrigger();
    return Boolean(trig && (this.acItems().length > 0 || trig.mode === "/"));
  });
  protected readonly acActiveId = computed(() => {
    if (!this.acOpen() || !this.acItems().length) return null;
    return `ac-opt-${Math.min(this.acIndex(), this.acItems().length - 1)}`;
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
      const members: AutocompleteItem[] = (this.space()?.people ?? [])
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
  protected readonly activeBindings = computed(() =>
    this.bindings().filter((b) => b.enabled),
  );
  protected readonly pendingBridgeLinks = computed(() =>
    this.bindings().flatMap((b) =>
      (b.my_pending_links ?? []).map((extId) => ({
        bindingId: b.binding_id,
        provider: b.provider,
        channel: b.external_channel_name || b.external_channel_id,
        extId,
      })),
    ),
  );
  protected readonly draft = signal("");
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly inspecting = signal<CitationTarget | undefined>(undefined);
  protected readonly fmtBytes = formatBytes;

  // Live streaming state (task_id -> ephemeral streaming draft)
  protected readonly streamMap = signal<Record<string, StreamDraft>>({});
  protected readonly activeStreams = computed(() => {
    const deliveredTasks = new Set(
      this.messages()
        .filter((m) => m.kind === "agent" && m.task_id)
        .map((m) => m.task_id!),
    );
    return Object.values(this.streamMap()).filter((d) => !deliveredTasks.has(d.task_id));
  });

  // Upload & artifact drawer state
  protected readonly pendingFiles = signal<UploadedFile[]>([]);
  protected readonly uploading = signal(false);
  protected readonly sending = signal(false);
  protected readonly dragActive = signal(false);
  private dragDepth = 0;
  protected readonly previewingFileId = signal<string | undefined>(undefined);
  protected readonly lineageArtifactId = signal<string | undefined>(undefined);

  // Share drawer state
  protected readonly sharing = signal<Message | undefined>(undefined);
  protected readonly shareTargetId = signal<string | undefined>(undefined);
  protected readonly shareBusy = signal(false);
  protected readonly shareBlocked = signal<
    { reason: string; prompt?: string } | undefined
  >(undefined);
  protected readonly shareDone = signal(false);

  // Thread drawer state
  protected readonly threadRoot = signal<Message | undefined>(undefined);
  protected readonly threadReplies = signal<Message[]>([]);
  protected readonly replyDraft = signal("");

  // Invite modal + wall-crossing + compliance release + lineage state
  protected readonly inviting = signal(false);
  protected readonly inviteQ = signal("");
  protected readonly inviteMatches = signal<Person[]>([]);
  protected readonly inviteChecks = signal<
    Record<string, { allowed: boolean; reason: string | null }>
  >({});
  protected readonly inviteError = signal<string | undefined>(undefined);
  protected readonly wcCandidate = signal<Person | undefined>(undefined);
  protected readonly wcPurpose = signal("");
  protected readonly wcHours = signal(72);
  protected readonly wcNotice = signal<string | undefined>(undefined);
  protected readonly releaseOpen = signal(false);
  protected readonly releaseDraft = signal("");
  protected readonly releaseJust = signal("");
  protected readonly releaseStatus = signal<string | undefined>(undefined);
  protected readonly releaseError = signal<string | undefined>(undefined);
  protected readonly lineageMsgId = signal<string | undefined>(undefined);

  private readonly feed = viewChild<ElementRef<HTMLElement>>("feed");
  private readonly composerEl = viewChild<ElementRef<HTMLTextAreaElement>>("composerEl");
  private readonly personalRenameInput = viewChild<ElementRef<HTMLInputElement>>("personalRenameInput");
  private readonly artifactDrawer = viewChild<{ confirmDiscardIfDirty: () => boolean }>("artDrawer");

  protected readonly scope = computed(
    () => SCOPE[this.viewSpace()?.kind ?? "personal"]!,
  );
  protected readonly kindLabel = computed(
    () =>
      ({
        personal: "Personal session",
        private: "Private room",
        division: "Division space",
      })[this.viewSpace()?.kind ?? "personal"],
  );
  protected readonly myName = computed(() =>
    nameOf(this.viewSpace()?.people ?? [], this.me()),
  );
  protected readonly shareTargets = computed(() =>
    this.allSpaces().filter(
      (sp) =>
        sp.member && sp.kind !== "personal" && sp.space_id !== this.spaceId(),
    ),
  );
  protected readonly targetName = computed(() => {
    const sp = this.shareTargets().find(
      (x) => x.space_id === this.shareTargetId(),
    );
    return sp
      ? sp.kind === "division"
        ? `# ${sp.name}`
        : sp.name
      : "that room";
  });

  constructor() {
    effect((onCleanup) => {
      const id = this.spaceId();
      untracked(() => {
        // Frame-0 SWR hydrate: immediately render cached space/messages/files/memories if available (zero flash!).
        const cached = getCachedSpace(id);
        this.space.set(cached?.space);
        this.messages.set(cached?.messages ?? []);
        this.files.set(cached?.files ?? []);
        this.memories.set(cached?.memories ?? []);
        this.bindings.set(cached?.bindings ?? []);
        if (cached?.skills) this.skills.set(cached.skills);
        this.messagesLoaded.set(Boolean(cached?.messages));
        this.filesLoaded.set(Boolean(cached?.files));
        this.memoriesLoaded.set(Boolean(cached?.memories));
        this.peopleLoaded.set(Boolean(cached?.space));
        this.renamingPersonal.set(false);
        this.renameDraft.set("");
        this.loadError.set(undefined);
        this.wsMessages.clear();
        this.rapid4401Count = 0;
        this.last4401At = 0;
        window.clearTimeout(this.reconnect4401Timer);
        this.reconnect4401Timer = undefined;
        this.presence.set([]);
        this.typers.set([]);
        this.streamMap.set({});
        this.pendingFiles.set([]);
        this.draft.set("");
        this.cursorPos.set(0);
        this.acDismissed.set(false);
        this.acIndex.set(0);
        this.selectedSkill.set(undefined);
        this.skillValues.set({});
        this.skillExtraNote.set("");
        this.error.set(undefined);
        this.diffRequest.set(undefined);
        this.inspecting.set(undefined);
        this.previewingFileId.set(undefined);
        this.lineageMsgId.set(undefined);
        this.lineageArtifactId.set(undefined);
        this.sharing.set(undefined);
        this.shareBlocked.set(undefined);
        this.shareDone.set(false);
        this.releaseOpen.set(false);
        this.releaseDraft.set("");
        this.releaseJust.set("");
        this.releaseStatus.set(undefined);
        this.releaseError.set(undefined);
        this.inviting.set(false);
        this.inviteQ.set("");
        this.inviteMatches.set([]);
        this.inviteChecks.set({});
        this.inviteError.set(undefined);
        this.wcCandidate.set(undefined);
        this.wcPurpose.set("");
        this.wcNotice.set(undefined);
        this.threadRoot.set(undefined);
        this.replyDraft.set("");
        this.mobileAsideOpen.set(false);
        this.scopeExpanded.set(false);
        this.previewTargetPage.set(undefined);
        void this.loadProgressive(id);
        void this.loadSkills();
      });
      this.wsEpoch = getCacheEpoch();
      const handle = live(id, (u) => {
        if (this.wsEpoch !== getCacheEpoch() || this.spaceId() !== id) return;
        if (u.closedCode === 4401) {
          // HIGH-1 + B2: Probe /api/me so an SSO proxy with a refreshed token reconnects silently
          // without kicking the user or discarding unsaved Office edits, with exponential backoff and a
          // hard cap so a skew/proxy mismatch can NEVER trigger a tight reconnect storm!
          const now = Date.now();
          if (now - this.last4401At < 10_000) {
            this.rapid4401Count++;
          } else {
            this.rapid4401Count = 1;
          }
          this.last4401At = now;
          if (this.rapid4401Count > 2) {
            this.authExpired.emit();
            return;
          }
          const probeEpoch = this.wsEpoch;
          const delayMs = this.rapid4401Count === 1 ? 0 : Math.min(1000 * 2 ** (this.rapid4401Count - 1), 4000);
          void api
            .me()
            .then((p) => {
              if (this.spaceId() !== id || this.wsEpoch !== probeEpoch) return;
              if (p.principal_id === this.me()) {
                window.clearTimeout(this.reconnect4401Timer);
                if (delayMs === 0) {
                  this.liveHandle?.reconnect();
                } else {
                  this.reconnect4401Timer = window.setTimeout(() => {
                    if (this.spaceId() === id && this.wsEpoch === probeEpoch) {
                      this.liveHandle?.reconnect();
                    }
                  }, delayMs);
                }
              } else {
                this.authExpired.emit();
              }
            })
            .catch(() => {
              if (this.spaceId() === id && this.wsEpoch === probeEpoch) {
                this.authExpired.emit();
              }
            });
          return;
        }
        if (u.closedCode === 4403 || u.closedCode === 4404) {
          invalidateSpaceCache(id);
          this.left.emit();
          return;
        }
        if (u.reconnected) {
          // Reset client drafts & stale typers on WS reconnect (M9/M10).
          this.streamMap.set({});
          this.typers.set([]);
        }
        if (u.stream) this.applyStreamEvent(u.stream);
        if (u.approvals) {
          this.approvals.set(u.approvals);
          this.activityChanged.emit();
        }
        if (u.files) {
          this.files.set(u.files);
          this.filesLoaded.set(true);
          setCachedSpace(id, { files: u.files }, this.wsEpoch);
        }
        if (u.memories) {
          this.memories.set(u.memories);
          this.memoriesLoaded.set(true);
          setCachedSpace(id, { memories: u.memories }, this.wsEpoch);
        }
        if (u.presence) this.presence.set(u.presence);
        if (u.typing) this.typers.set(u.typing);
        if (!u.messages) return;
        this.messagesLoaded.set(true);
        for (const m of u.messages) {
          this.wsMessages.set(m.message_id, m);
        }
        if (!u.messages.length) {
          setCachedSpace(id, { messages: this.messages() }, this.wsEpoch);
          return;
        }
        this.messages.update((old) => {
          const byId = new Map(old.map((m) => [m.message_id, m]));
          for (const m of u.messages!) byId.set(m.message_id, m);
          const merged = [...byId.values()].sort((a, b) =>
            a.created_at.localeCompare(b.created_at),
          );
          setCachedSpace(id, { messages: merged }, this.wsEpoch);
          return merged;
        });
        // Clear any streaming draft whose finalized agent message just arrived.
        const finishedIds = u.messages
          .filter((m) => m.kind === "agent" && m.task_id)
          .map((m) => m.task_id!);
        if (finishedIds.length) {
          this.streamMap.update((cur) => {
            const next = { ...cur };
            for (const tid of finishedIds) delete next[tid];
            return next;
          });
        }
        if (u.messages.some((m) => m.kind === "agent" || m.kind === "event" || m.kind === "task")) {
          this.activityChanged.emit();
        }
        if (u.messages.some((m) => m.kind === "agent" || m.kind === "event"))
          void this.load();
      });
      this.liveHandle = handle;
      // Expire idle client drafts after 90s so cancelled/disconnected runs never stick on screen (M9).
      const staleSweep = window.setInterval(() => {
        const cutoff = Date.now() - 90_000;
        this.streamMap.update((cur) => {
          let changed = false;
          const next: Record<string, StreamDraft> = {};
          for (const [k, d] of Object.entries(cur)) {
            if ((d.updatedAt ?? Date.now()) >= cutoff) next[k] = d;
            else changed = true;
          }
          return changed ? next : cur;
        });
      }, 15_000);
      onCleanup(() => {
        window.clearInterval(staleSweep);
        window.clearTimeout(this.typingIdleTimer);
        window.clearTimeout(this.reconnect4401Timer);
        this.reconnect4401Timer = undefined;
        handle.sendTyping(false);
        handle.close();
        if (this.liveHandle === handle) this.liveHandle = undefined;
      });
    });
    effect(() => {
      this.messages().length;
      const streams = this.activeStreams();
      const streamChars = streams.reduce((n, s) => n + s.text.length + s.activities.length, 0);
      void streamChars;
      const el = this.feed()?.nativeElement;
      if (el) {
        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
        if (nearBottom || this.messages().length <= 3) {
          setTimeout(() => el.scrollTo({ top: el.scrollHeight }));
        }
      }
    });
    effect((onCleanup) => {
      if (!this.inviting()) return;
      const q = this.inviteQ();
      const s = this.space();
      if (!s) return;
      let cancelled = false;
      const t = setTimeout(async () => {
        // Never auto-probe barrier status on search results (M3): barrier check runs only when adding a specific person.
        const people = (await api.people(q)).filter(
          (x) => !s.members.includes(x.principal_id),
        );
        if (!cancelled) this.inviteMatches.set(people);
      }, 180);
      onCleanup(() => {
        cancelled = true;
        clearTimeout(t);
      });
    });
  }

  /** Independent progressive load: each panel paints the millisecond its own request finishes! */
  private loadProgressive(sid: string) {
    const ep = getCacheEpoch();
    void api
      .space(sid)
      .then((s) => {
        if (ep !== getCacheEpoch()) return;
        setCachedSpace(sid, { space: s }, ep);
        if (this.spaceId() !== sid) return;
        this.loadError.set(undefined);
        this.space.set(s);
        this.peopleLoaded.set(true);
        if (s.kind !== "personal") {
          void api
            .channelBindings(sid)
            .then((b) => {
              if (ep !== getCacheEpoch()) return;
              setCachedSpace(sid, { bindings: b }, ep);
              if (this.spaceId() === sid) this.bindings.set(b);
            })
            .catch(() => undefined);
        } else {
          this.bindings.set([]);
        }
      })
      .catch((err) => {
        if (ep !== getCacheEpoch() || this.spaceId() !== sid) return;
        if (err instanceof ApiError && err.status === 401) {
          this.authExpired.emit();
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          invalidateSpaceCache(sid);
          this.left.emit();
          return;
        }
        this.peopleLoaded.set(true);
        this.loadError.set(
          err instanceof Error && err.message
            ? `Couldn't load room details: ${err.message}`
            : "Couldn't load room details. Check your connection and retry.",
        );
      });

    void api
      .messages(sid)
      .then((msgs) => {
        if (ep !== getCacheEpoch()) return;
        // H9 + MEDIUM-2: Replace stale pre-open cached messages with the authoritative server snapshot
        // (dropping revoked messages) while preserving any fresh messages delivered on THIS room's live WS
        // while the HTTP request was in flight.
        if (this.spaceId() !== sid) {
          setCachedSpace(sid, { messages: msgs }, ep);
          return;
        }
        const byId = new Map(msgs.map((m) => [m.message_id, m]));
        for (const [mid, m] of this.wsMessages) {
          if (!byId.has(mid)) byId.set(mid, m);
        }
        const merged = [...byId.values()].sort((a, b) =>
          a.created_at.localeCompare(b.created_at),
        );
        setCachedSpace(sid, { messages: merged }, ep);
        this.messages.set(merged);
        this.messagesLoaded.set(true);
      })
      .catch((err) => {
        if (ep !== getCacheEpoch() || this.spaceId() !== sid) return;
        this.messagesLoaded.set(true);
        if (err instanceof ApiError && err.status === 401) {
          this.authExpired.emit();
        } else if (!this.messages().length && !this.loadError()) {
          this.loadError.set(
            err instanceof Error && err.message
              ? `Couldn't load messages: ${err.message}`
              : "Couldn't load messages. Please retry.",
          );
        }
      });

    void api
      .artifacts(sid)
      .then((f) => {
        if (ep !== getCacheEpoch()) return;
        setCachedSpace(sid, { files: f }, ep);
        if (this.spaceId() !== sid) return;
        this.files.set(f);
        this.filesLoaded.set(true);
      })
      .catch(() => {
        if (ep === getCacheEpoch() && this.spaceId() === sid) this.filesLoaded.set(true);
      });

    void api
      .memories(sid)
      .then((m) => {
        if (ep !== getCacheEpoch()) return;
        setCachedSpace(sid, { memories: m }, ep);
        if (this.spaceId() !== sid) return;
        this.memories.set(m);
        this.memoriesLoaded.set(true);
      })
      .catch(() => {
        if (ep === getCacheEpoch() && this.spaceId() === sid) this.memoriesLoaded.set(true);
      });
  }

  protected retryLoad() {
    this.loadError.set(undefined);
    this.peopleLoaded.set(false);
    this.messagesLoaded.set(false);
    this.loadProgressive(this.spaceId());
  }

  /** Reconnect live WebSocket after in-place re-authentication without unmounting the room or Office editor (HIGH-1 + M4). */
  reconnectLive() {
    const sid = this.spaceId();
    const ep = getCacheEpoch();
    this.wsEpoch = ep;
    this.rapid4401Count = 0;
    this.last4401At = 0;
    window.clearTimeout(this.reconnect4401Timer);
    this.reconnect4401Timer = undefined;
    // M4: Clear pre-expiry WS message cache and authoritatively reload messages so any revoked messages
    // disappear immediately on same-user re-auth while keeping the mounted Office editor intact!
    this.wsMessages.clear();
    this.liveHandle?.reconnect();
    void api
      .messages(sid)
      .then((msgs) => {
        if (ep !== getCacheEpoch() || this.spaceId() !== sid) return;
        const byId = new Map(msgs.map((m) => [m.message_id, m]));
        for (const [mid, m] of this.wsMessages) {
          if (!byId.has(mid)) byId.set(mid, m);
        }
        const merged = [...byId.values()].sort((a, b) =>
          a.created_at.localeCompare(b.created_at),
        );
        setCachedSpace(sid, { messages: merged }, ep);
        this.messages.set(merged);
        this.messagesLoaded.set(true);
      })
      .catch((err) => {
        if (ep !== getCacheEpoch() || this.spaceId() !== sid) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          invalidateSpaceCache(sid);
          this.left.emit();
        } else if (err instanceof ApiError && err.status === 401) {
          this.authExpired.emit();
        }
      });
    void this.load().catch((err) => {
      if (ep !== getCacheEpoch() || this.spaceId() !== sid) return;
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        invalidateSpaceCache(sid);
        this.left.emit();
      } else if (err instanceof ApiError && err.status === 401) {
        this.authExpired.emit();
      }
    });
  }

  protected reloadPage() {
    location.reload();
  }

  async load() {
    const sid = this.spaceId();
    const ep = getCacheEpoch();
    const [s, f, m, b] = await Promise.all([
      api.space(sid),
      api.artifacts(sid),
      api.memories(sid).catch(() => [] as RoomMemory[]),
      api.channelBindings(sid).catch(() => [] as ChannelBinding[]),
    ]);
    if (ep !== getCacheEpoch()) return;
    const effB = s.kind === "personal" ? [] : b;
    setCachedSpace(sid, { space: s, files: f, memories: m, bindings: effB }, ep);
    if (this.spaceId() !== sid) return;
    this.loadError.set(undefined);
    this.space.set(s);
    this.files.set(f);
    this.memories.set(m);
    this.bindings.set(effB);
    this.peopleLoaded.set(true);
    this.filesLoaded.set(true);
    this.memoriesLoaded.set(true);
  }

  private async loadSkills() {
    const sid = this.spaceId();
    const ep = getCacheEpoch();
    try {
      const sk = await api.skills(sid);
      if (ep !== getCacheEpoch()) return;
      setCachedSpace(sid, { skills: sk }, ep);
      if (this.spaceId() === sid) this.skills.set(sk);
    } catch {
      /* keep previous skills */
    }
  }

  protected startPersonalRename(currentName: string) {
    this.personalRenameCancelled = false;
    this.personalRenameOriginal = currentName;
    this.renameDraft.set(currentName);
    this.renamingPersonal.set(true);
    setTimeout(() => {
      const el = this.personalRenameInput()?.nativeElement;
      el?.focus();
      el?.select();
    });
  }

  protected cancelPersonalRename() {
    this.personalRenameCancelled = true;
    this.renamingPersonal.set(false);
  }

  protected commitPersonalRenameOnBlur() {
    if (this.personalRenameCancelled || !this.renamingPersonal()) {
      this.personalRenameCancelled = false;
      return;
    }
    const next = this.renameDraft().trim();
    this.renamingPersonal.set(false);
    if (!next || next === this.personalRenameOriginal) return;
    void this.persistPersonalRename(next);
  }

  protected async savePersonalRename(e: Event) {
    e.preventDefault();
    this.personalRenameCancelled = true;
    const next = this.renameDraft().trim();
    this.renamingPersonal.set(false);
    if (!next || next === this.personalRenameOriginal) return;
    await this.persistPersonalRename(next);
  }

  private async persistPersonalRename(next: string) {
    const sid = this.spaceId();
    try {
      await api.updateSpace(sid, { name: next });
      invalidateSpaceCache(sid);
      this.space.update((cur) => (cur ? { ...cur, name: next } : cur));
      this.activityChanged.emit();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected onEscape(e: Event) {
    // Pass2-LOW (M22): Let topmost child overlays/popovers handle Escape without closing panels behind them!
    if (
      this.diffRequest() ||
      this.lineageMsgId() ||
      this.lineageArtifactId() ||
      this.inspecting() ||
      this.previewingFileId() ||
      this.acOpen()
    ) {
      return;
    }
    if (this.inviting()) {
      e.preventDefault();
      this.inviting.set(false);
    } else if (this.sharing()) {
      e.preventDefault();
      this.closeShare();
    } else if (this.threadRoot()) {
      e.preventDefault();
      this.threadRoot.set(undefined);
    } else if (this.mobileAsideOpen()) {
      e.preventDefault();
      this.mobileAsideOpen.set(false);
    }
  }

  protected onWindowResize() {
    if (this.mobileAsideOpen() && typeof window !== "undefined" && window.innerWidth > 1100) {
      this.mobileAsideOpen.set(false);
    }
  }

  protected async leave() {
    if (this.artifactDrawer()?.confirmDiscardIfDirty() === false) return;
    const sp = this.viewSpace();
    const label = sp?.kind === "division" ? `division space "# ${sp.name}"` : `room "${sp?.name ?? "this room"}"`;
    if (!window.confirm(`Leave ${label}? You can rejoin later if permitted.`)) {
      return;
    }
    const sid = this.spaceId();
    this.error.set(undefined);
    try {
      await api.leave(sid);
      invalidateSpaceCache(sid);
      this.left.emit();
    } catch (err) {
      this.error.set((err as Error).message || "Could not leave this space.");
    }
  }

  private applyStreamEvent(ev: StreamEvent) {
    const tid = ev.task_id;
    if (!tid) return;
    if (ev.kind === "clear") {
      this.streamMap.update((cur) => {
        if (!(tid in cur)) return cur;
        const next = { ...cur };
        delete next[tid];
        return next;
      });
      return;
    }
    this.streamMap.update((cur) => {
      const prev: StreamDraft = cur[tid] ?? {
        task_id: tid,
        role: ev.role || "lead",
        text: "",
        thinking: "",
        activities: [],
        seq: 0,
        updatedAt: Date.now(),
      };
      const seq = ev.seq ?? 0;
      // Drop duplicate or out-of-order token/thinking frames (seq <= prev.seq) so deltas never double (H2).
      if ((ev.kind === "token" || ev.kind === "thinking") && seq && seq <= prev.seq) {
        return cur;
      }
      if (seq && seq < prev.seq && ev.kind !== "snapshot") return cur;
      const next: StreamDraft = {
        ...prev,
        role: ev.role || prev.role,
        seq: Math.max(prev.seq, seq),
        updatedAt: Date.now(),
        activities: [...prev.activities],
      };
      if (ev.kind === "snapshot") {
        next.text = ev.text ?? prev.text;
        next.thinking = ev.thinking ?? prev.thinking;
        if (ev.activities) next.activities = [...ev.activities];
      } else if (ev.kind === "token") {
        if (typeof ev.text === "string") next.text = ev.text;
        else if (typeof ev.delta === "string") next.text = ev.reset ? ev.delta : prev.text + ev.delta;
      } else if (ev.kind === "thinking") {
        if (typeof ev.thinking === "string") next.thinking = ev.thinking;
        else if (typeof ev.delta === "string") next.thinking = ev.reset ? ev.delta : prev.thinking + ev.delta;
      } else if (ev.kind === "activity") {
        const sid = ev.step_id || ev.tool || String(next.activities.length);
        const item = {
          step_id: sid,
          tool: ev.tool || "",
          label: ev.label || ev.tool || "",
          role: ev.role || next.role,
          status: ev.status || "running",
        };
        const idx = next.activities.findIndex((a) => a.step_id === sid);
        if (idx >= 0) next.activities[idx] = item;
        else next.activities.push(item);
      }
      return { ...cur, [tid]: next };
    });
  }

  protected onDraftInput(e: Event) {
    const el = e.target as HTMLTextAreaElement;
    this.draft.set(el.value);
    this.cursorPos.set(el.selectionStart ?? el.value.length);
    this.acDismissed.set(false);
    this.acIndex.set(0);
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    this.notifyTyping(el.value.trim().length > 0);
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
    this.notifyTyping(false);
    this.acDismissed.set(true);
  }

  private notifyTyping(active: boolean) {
    if (!this.liveHandle) return;
    window.clearTimeout(this.typingIdleTimer);
    if (!active) {
      this.liveHandle.sendTyping(false);
      return;
    }
    const now = Date.now();
    if (now - this.lastTypingPush >= 1500) {
      this.lastTypingPush = now;
      this.liveHandle.sendTyping(true);
    }
    this.typingIdleTimer = window.setTimeout(() => {
      this.liveHandle?.sendTyping(false);
    }, 3500);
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
                epoch: this.space()?.current_epoch ?? 1,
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
    this.error.set(undefined);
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
        this.notifyTyping(false);
      }
    } catch (err) {
      if (this.spaceId() === sid) this.error.set((err as Error).message);
    } finally {
      this.sending.set(false);
    }
  }

  protected async pinMessage(m: Message) {
    this.error.set(undefined);
    try {
      await api.createMemory(this.spaceId(), { source_message_id: m.message_id });
      this.memories.set(await api.memories(this.spaceId()));
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async createManualMemory(ev: { title: string; body: string }) {
    this.error.set(undefined);
    try {
      await api.createMemory(this.spaceId(), ev);
      this.memories.set(await api.memories(this.spaceId()));
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async removeMemory(memoryId: string) {
    this.error.set(undefined);
    try {
      await api.deleteMemory(this.spaceId(), memoryId);
      this.memories.update((list) => list.filter((m) => m.memory_id !== memoryId));
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected openFilesDiff(ev: { leftId: string; rightId: string }) {
    this.diffRequest.set({
      kind: "artifacts",
      spaceId: this.spaceId(),
      leftId: ev.leftId,
      rightId: ev.rightId,
    });
  }

  protected openPlaybookDiff(ev: { playbookId: string; leftRunId: string; rightRunId: string }) {
    this.diffRequest.set({
      kind: "playbook_runs",
      playbookId: ev.playbookId,
      leftRunId: ev.leftRunId,
      rightRunId: ev.rightRunId,
    });
  }

  protected stageArtifactForSandbox(a: Artifact) {
    // M7/M8: Never silently discard unsaved Office edits when jumping to Analyst sandbox!
    if (this.artifactDrawer()?.confirmDiscardIfDirty() === false) return;
    this.pendingFiles.update((list) =>
      list.some((x) => x.artifact_id === a.artifact_id)
        ? list
        : [
            ...list,
            {
              artifact_id: a.artifact_id,
              space_id: this.spaceId(),
              epoch: a.epoch ?? this.space()?.current_epoch ?? 1,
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
    this.closeFilePreview();
    setTimeout(() => this.composerEl()?.nativeElement.focus());
  }

  protected onComposerPaste(e: ClipboardEvent) {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length) {
      e.preventDefault();
      void this.uploadFiles(files, false);
    }
  }

  protected onDragEnter(e: DragEvent) {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    this.dragDepth++;
    this.dragActive.set(true);
  }

  protected onDragOver(e: DragEvent) {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  }

  protected onDragLeave(e: DragEvent) {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (this.dragDepth === 0) this.dragActive.set(false);
  }

  protected onDrop(e: DragEvent) {
    e.preventDefault();
    this.dragDepth = 0;
    this.dragActive.set(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) {
      // Dropping onto the room shares files into the feed AND stages them as attachments if the user wants to ask @lead.
      void this.uploadFiles(files, true);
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

  private async uploadFiles(files: File[], postDirectly: boolean) {
    const sid = this.spaceId();
    this.error.set(undefined);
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
        await this.load();
        if (skipped > 0) {
          this.error.set(`Uploaded the first 5 files (${skipped} extra ${skipped === 1 ? "file was" : "files were"} skipped).`);
        }
      }
    } catch (err) {
      if (this.spaceId() === sid) this.error.set((err as Error).message);
    } finally {
      this.uploading.set(false);
    }
  }

  confirmDiscardIfDirty(): boolean {
    return this.artifactDrawer()?.confirmDiscardIfDirty() ?? true;
  }

  protected openFilePreview(target: string | DiffFileJump) {
    const artifactId = typeof target === "string" ? target : target.artifactId;
    const page = typeof target === "string" ? undefined : (target.page ?? undefined);
    // B4 / MEDIUM-1 / M7: Confirm before replacing OR resetting the active Office editor
    // (including `page` changing from 1 -> undefined when clicking the feed chip after a diff jump!).
    const curId = this.previewingFileId();
    if (curId === artifactId && page === undefined && this.previewTargetPage() === undefined) {
      this.diffRequest.set(undefined);
      return;
    }
    if (
      curId &&
      (curId !== artifactId || page !== this.previewTargetPage() || page !== undefined) &&
      this.artifactDrawer()?.confirmDiscardIfDirty() === false
    ) {
      return;
    }
    this.diffRequest.set(undefined);
    this.inspecting.set(undefined);
    this.sharing.set(undefined);
    this.threadRoot.set(undefined);
    this.previewingFileId.set(artifactId);
    this.previewTargetPage.set(page);
  }

  protected closeFilePreview() {
    this.previewingFileId.set(undefined);
    this.previewTargetPage.set(undefined);
  }

  protected async send(e: Event, ask: boolean) {
    e.preventDefault();
    if (this.sending()) return;
    const sid = this.spaceId();
    const text = this.draft().trim();
    const staged = this.pendingFiles();
    if (!text && !staged.length) return;
    // Pass2-M17: Guard sending BEFORE awaiting resolveSkill and lock target room id `sid`
    // so double-Enter never runs a skill twice and switching rooms mid-resolve never posts to the new room!
    this.sending.set(true);
    this.error.set(undefined);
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
            this.notifyTyping(false);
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
        this.notifyTyping(false);
        // Only remove the files that were actually sent, preserving any uploaded mid-request (L3).
        if (sentSet.size > 0) {
          this.pendingFiles.update((list) => list.filter((f) => !sentSet.has(f.artifact_id)));
        }
      }
    } catch (err) {
      if (this.spaceId() === sid) this.error.set((err as Error).message);
    } finally {
      this.sending.set(false);
    }
  }

  protected async rerunQuestion(prompt: string) {
    await api.startRun(this.spaceId(), prompt);
  }

  protected openCitation(target: CitationTarget) {
    if (this.artifactDrawer()?.confirmDiscardIfDirty() === false) return;
    this.diffRequest.set(undefined);
    this.previewingFileId.set(undefined);
    this.sharing.set(undefined);
    this.threadRoot.set(undefined);
    this.inspecting.set(target);
  }

  protected async confirmBridgeLink(bindingId: string, externalUserId: string) {
    this.error.set(undefined);
    try {
      await api.confirmChannelLink(bindingId, externalUserId);
      await this.load();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected openShare(m: Message) {
    if (this.artifactDrawer()?.confirmDiscardIfDirty() === false) return;
    this.previewingFileId.set(undefined);
    this.inspecting.set(undefined);
    this.threadRoot.set(undefined);
    this.sharing.set(m);
    this.shareBlocked.set(undefined);
    this.shareDone.set(false);
    this.shareTargetId.set(this.shareTargets()[0]?.space_id);
  }

  protected closeShare() {
    this.sharing.set(undefined);
    this.shareBlocked.set(undefined);
    this.shareDone.set(false);
    this.releaseOpen.set(false);
    this.releaseStatus.set(undefined);
    this.releaseError.set(undefined);
  }

  protected openReleaseForm(_m: Message) {
    this.releaseOpen.set(true);
    // Start blank so users actively author a redacted/aggregated summary rather than copying restricted text verbatim.
    this.releaseDraft.set("");
    this.releaseStatus.set(undefined);
    this.releaseError.set(undefined);
  }

  protected async submitRelease(e: Event, m: Message) {
    e.preventDefault();
    const target = this.shareTargetId();
    if (!target) return;
    this.releaseStatus.set(undefined);
    this.releaseError.set(undefined);
    try {
      await api.requestRelease(
        m.message_id,
        target,
        this.releaseDraft().trim(),
        this.releaseJust().trim(),
      );
      this.releaseStatus.set("Submitted to Compliance for review.");
      this.releaseJust.set("");
    } catch (err) {
      this.releaseError.set((err as Error).message);
    }
  }

  protected async submitWallCrossing(e: Event, pid: string) {
    e.preventDefault();
    this.inviteError.set(undefined);
    this.wcNotice.set(undefined);
    try {
      await api.requestWallCrossing(
        pid,
        this.spaceId(),
        this.wcPurpose().trim(),
        this.wcHours(),
      );
      this.wcCandidate.set(undefined);
      this.wcPurpose.set("");
      this.wcNotice.set(
        "Wall-crossing request submitted to Compliance for approval.",
      );
    } catch (err) {
      this.inviteError.set((err as Error).message);
    }
  }

  protected async submitShare(m: Message) {
    const target = this.shareTargetId();
    if (!target) return;
    this.shareBusy.set(true);
    this.shareBlocked.set(undefined);
    try {
      await api.shareMessage(m.message_id, target);
      this.shareDone.set(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        const reason =
          err.detail?.reason ??
          "Not everyone in this room can access everything this answer used.";
        const prompt = err.detail?.prompt ?? undefined;
        this.shareBlocked.set({ reason, prompt });
      } else {
        this.shareBlocked.set({ reason: (err as Error).message });
      }
    } finally {
      this.shareBusy.set(false);
    }
  }

  protected async askInTargetRoom(prompt: string) {
    const target = this.shareTargetId();
    if (!target) return;
    try {
      await api.startRun(target, prompt);
      this.closeShare();
      this.openSpace.emit(target);
    } catch (err) {
      this.shareBlocked.set({
        reason: (err as Error).message || "Could not start task in target room.",
        prompt,
      });
    }
  }

  protected async openThread(m: Message) {
    if (this.artifactDrawer()?.confirmDiscardIfDirty() === false) return;
    this.previewingFileId.set(undefined);
    this.inspecting.set(undefined);
    this.sharing.set(undefined);
    this.threadRoot.set(m);
    this.threadReplies.set(await api.messages(this.spaceId(), m.message_id));
  }

  protected async sendReply(e: Event) {
    e.preventDefault();
    const root = this.threadRoot();
    const text = this.replyDraft().trim();
    if (!root || !text) return;
    const mention = /^@(conclave|lead)\b\s*/i;
    if (mention.test(text))
      await api.startRun(
        this.spaceId(),
        text.replace(mention, ""),
        root.message_id,
      );
    else await api.post(this.spaceId(), text, root.message_id);
    this.replyDraft.set("");
    this.threadReplies.set(await api.messages(this.spaceId(), root.message_id));
  }

  protected async addMember(pid: string) {
    this.inviteError.set(undefined);
    try {
      await api.invite(this.spaceId(), pid);
      this.inviteQ.set("");
      this.inviting.set(false);
      await this.load();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        this.inviteChecks.update((m) => ({
          ...m,
          [pid]: { allowed: false, reason: err.message },
        }));
      }
      this.inviteError.set((err as Error).message);
    }
  }
}
