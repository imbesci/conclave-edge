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
  getCachedModels,
  getCachedSpace,
  getCacheEpoch,
  invalidateSpaceCache,
  loadThreadModelPref,
  setCachedSpace,
  type Approval,
  type Artifact,
  type ChannelBinding,
  live,
  type LiveHandle,
  type Message,
  type PresenceViewer,
  type RoomMemory,
  type Skill,
  type Space,
  type SpaceDetail,
  type SpaceTaskSummary,
  type StreamDraft,
  type StreamEvent,
  type StreamSteer,
  type TaskSteer,
} from "./api";
import { ArtifactDrawerComponent } from "./artifact-drawer";
import {
  CitationDrawerComponent,
  type CitationTarget,
} from "./citation-drawer";
import { DiffDrawerComponent, type DiffFileJump, type DiffRequest } from "./diff-drawer";
import {
  LiveStreamCardComponent,
  MessageComponent,
  type TaskRunSnapshot,
} from "./feed";
import { HlmBadgeDirective, HlmButtonDirective } from "./hlm";
import { LineageModalComponent } from "./lineage-modal";
import { AsideComponent } from "./space/space-aside";
import { SpaceComposerComponent } from "./space/space-composer";
import { SpaceInviteModalComponent } from "./space/space-invite-modal";
import { SpaceShareDrawerComponent } from "./space/space-share-drawer";
import { SpaceThreadDrawerComponent } from "./space/space-thread-drawer";
import { AvatarComponent, IconComponent, nameOf } from "./ui";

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
  selector: "conclave-space",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ArtifactDrawerComponent,
    AsideComponent,
    AvatarComponent,
    CitationDrawerComponent,
    DiffDrawerComponent,
    HlmBadgeDirective,
    HlmButtonDirective,
    IconComponent,
    LineageModalComponent,
    LiveStreamCardComponent,
    MessageComponent,
    SpaceComposerComponent,
    SpaceInviteModalComponent,
    SpaceShareDrawerComponent,
    SpaceThreadDrawerComponent,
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
              <b>Drop files to attach to your message</b>
              <span class="lbl">Review or remove in the input bar before sending · PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, Markdown, TXT, or JSON</span>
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
              [spaceKind]="s.kind" [knownStatus]="m.task_id ? taskStatusMap()[m.task_id] : undefined"
              (openTask)="openTask.emit($event)" (share)="openShare($event)"
              (pin)="pinMessage($event)" (compareRuns)="openPlaybookDiff($event)"
              (openThread)="openThread($event)" (openLineage)="lineageMsgId.set($event)"
              (inspectCitation)="openCitation($event)" (previewFile)="openFilePreview($event)"
              (rerun)="rerunQuestion($event)" (runUpdated)="onRunUpdated($event)" />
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
          @for (qs of activeSteerBubbles(); track qs.steer_id) {
            <div class="user-turn" aria-label="Queued steer message">
              <div class="steer-bubble" [class.unread]="!qs.applied" [class.applied]="qs.applied">
                @if (qs.author !== me()) {
                  <div class="lbl" style="margin-bottom: 2px; font-weight: 600">{{ authorLabel(qs.author) }}</div>
                }
                <div class="user-bubble-text">{{ qs.text }}</div>
              </div>
              <div class="steer-meta">
                @if (qs.applied) {
                  <conclave-icon name="check" color="var(--ok)" [size]="11" />
                  <span>Read by agent</span>
                } @else {
                  <span class="dot asleep" style="width: 6px; height: 6px"></span>
                  <span>Queued · unread by agent</span>
                }
              </div>
            </div>
          }
        </section>

        <conclave-composer
          #composer
          [spaceId]="spaceId()"
          [spaceKind]="s.kind"
          [currentEpoch]="s.current_epoch"
          [me]="me()"
          [myName]="myName()"
          [people]="s.people"
          [onlineSet]="onlineSet()"
          [typers]="typers()"
          [skills]="skills()"
          [files]="files()"
          [externalError]="error()"
          [activeSteerTaskId]="activeSteerTask()?.taskId ?? null"
          [activeSteerRole]="activeSteerTask()?.role ?? null"
          [activeSteerCanStop]="activeSteerTask()?.canStop ?? false"
          (typingChange)="notifyTyping($event)"
          (openSkills)="openSkills.emit()"
          (activityChanged)="activityChanged.emit()"
          (uploaded)="load()"
          (steered)="onComposerSteered($event)"
          (stopped)="onComposerStopped($event)"
          (errorCleared)="error.set(undefined)" />
      </main>

      @if (inspecting(); as cite) {
        @defer {
          <conclave-citation-drawer [target]="cite" (closed)="inspecting.set(undefined)"
            (openLineage)="inspecting.set(undefined); lineageArtifactId.set(undefined); lineageMsgId.set($event)"
            (openArtifact)="openFilePreview($event)" />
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
        @defer (on immediate) {
          <conclave-share-drawer
            [message]="msg"
            [spaceId]="spaceId()"
            [allSpaces]="allSpaces()"
            (closed)="sharing.set(undefined)"
            (openSpace)="openSpace.emit($event)" />
        } @loading {
          <aside class="drawer"><div class="lbl" style="padding: 20px">Loading share…</div></aside>
        }
      } @else if (threadRoot(); as root) {
        @defer (on immediate) {
          <conclave-thread-drawer
            [spaceId]="spaceId()"
            [spaceKind]="s.kind"
            [root]="root"
            [people]="s.people"
            [me]="me()"
            [approvals]="approvals()"
            [files]="files()"
            (closed)="threadRoot.set(undefined)"
            (openTask)="openTask.emit($event)"
            (pin)="pinMessage($event)"
            (compareRuns)="openPlaybookDiff($event)"
            (inspectCitation)="openCitation($event)"
            (openLineage)="lineageMsgId.set($event)"
            (startRoom)="startRoom.emit()" />
        } @loading {
          <aside class="drawer"><div class="lbl" style="padding: 20px">Loading thread…</div></aside>
        }
      } @else {
        @if (mobileAsideOpen()) {
          <div class="mobile-aside-scrim" (click)="mobileAsideOpen.set(false)" aria-hidden="true"></div>
        }
        @defer (on immediate) {
          <conclave-aside [space]="s" [messages]="messages()" [files]="files()" [memories]="memories()"
            [taskStatuses]="taskStatusMap()"
            [filesLoaded]="filesLoaded()" [memoriesLoaded]="memoriesLoaded()" [peopleLoaded]="peopleLoaded()"
            [presence]="presence()" [approvals]="approvals()" [me]="me()"
            [mobileOpen]="mobileAsideOpen()" (closeMobile)="mobileAsideOpen.set(false)"
            (leaveRoom)="mobileAsideOpen.set(false); leave()"
            (openTask)="mobileAsideOpen.set(false); openTask.emit($event)"
            (preview)="mobileAsideOpen.set(false); openFilePreview($event)"
            (addMemory)="createManualMemory($event)" (unpinMemory)="removeMemory($event)"
            (compareFiles)="mobileAsideOpen.set(false); openFilesDiff($event)" />
        } @loading (after 80ms; minimum 120ms) {
          <aside class="aside" aria-hidden="true"><div class="skel-row skel"></div><div class="skel-row skel"></div></aside>
        }
      }

      @if (inviting()) {
        @defer (on immediate) {
          <conclave-invite-modal
            [spaceId]="spaceId()"
            [spaceName]="s.name"
            [members]="s.members"
            (closed)="inviting.set(false)"
            (added)="load()" />
        }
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
  readonly initialArtifactId = input<string | undefined>(undefined);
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
  readonly artifactChange = output<string | undefined>();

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
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly messages = signal<Message[]>([]);
  protected readonly approvals = signal<Approval[]>([]);
  protected readonly files = signal<Artifact[]>([]);
  protected readonly memories = signal<RoomMemory[]>([]);
  protected readonly spaceTasks = signal<SpaceTaskSummary[]>([]);
  protected readonly skills = signal<Skill[]>([]);
  protected readonly presence = signal<PresenceViewer[]>([]);
  protected readonly typers = signal<PresenceViewer[]>([]);
  protected readonly bindings = signal<ChannelBinding[]>([]);
  protected readonly onlineSet = computed(() => new Set(this.presence().map((v) => v.principal_id)));
  /** Frame-0 task statuses from one fast /tasks query + delivered agent replies + live updates (eliminates N+1 flashing blue dots). */
  protected readonly taskStatusMap = computed<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const t of this.spaceTasks()) {
      out[t.task_id] = t.status;
    }
    for (const m of this.messages()) {
      if (m.kind === "agent" && m.task_id && !out[m.task_id]) {
        out[m.task_id] = "done";
      }
    }
    for (const [tid, snap] of Object.entries(this.activeRuns())) {
      if (snap.phase && snap.phase !== "idle") {
        out[tid] = snap.phase;
      }
    }
    return out;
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

  // Live streaming state (task_id -> ephemeral streaming draft)
  protected readonly streamMap = signal<Record<string, StreamDraft>>({});
  protected readonly activeRuns = signal<Record<string, TaskRunSnapshot>>({});
  protected readonly localSteers = signal<Record<string, StreamSteer[]>>({});
  protected readonly activeStreams = computed(() => {
    const deliveredTasks = new Set(
      this.messages()
        .filter((m) => m.kind === "agent" && m.task_id)
        .map((m) => m.task_id!),
    );
    return Object.values(this.streamMap()).filter(
      (d) =>
        !deliveredTasks.has(d.task_id) &&
        (d.text.length > 0 || d.thinking.length > 0 || d.activities.length > 0),
    );
  });
  protected readonly activeSteerTask = computed<{ taskId: string; role: string; canStop: boolean } | null>(() => {
    const done = new Set(["done", "failed", "cancelled"]);
    const deliveredTasks = new Set(
      this.messages()
        .filter((m) => m.kind === "agent" && m.task_id)
        .map((m) => m.task_id!),
    );
    const msgs = this.messages();
    const personal = this.viewSpace()?.kind === "personal";
    const me = this.me();
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i]!;
      if (m.kind !== "task" || !m.task_id) continue;
      if (deliveredTasks.has(m.task_id)) continue;
      const canStop = personal || m.author === me || m.author.startsWith("svc:");
      const run = this.activeRuns()[m.task_id];
      if (run && !done.has(run.phase)) {
        return { taskId: run.taskId, role: run.role, canStop };
      }
      if (!run && this.streamMap()[m.task_id]) {
        return { taskId: m.task_id, role: this.streamMap()[m.task_id]!.role || "lead", canStop };
      }
    }
    const liveDrafts = this.activeStreams();
    if (liveDrafts.length) {
      const last = liveDrafts[liveDrafts.length - 1]!;
      return { taskId: last.task_id, role: last.role || "lead", canStop: personal };
    }
    return null;
  });
  protected readonly activeSteerBubbles = computed<StreamSteer[]>(() => {
    const active = this.activeSteerTask();
    if (!active) return [];
    const tid = active.taskId;
    const byId = new Map<string, StreamSteer>();
    const merge = (s: StreamSteer) => {
      const prev = byId.get(s.steer_id);
      if (prev) {
        byId.set(s.steer_id, { ...prev, ...s, applied: prev.applied || s.applied });
      } else {
        byId.set(s.steer_id, s);
      }
    };
    for (const s of this.activeRuns()[tid]?.steers ?? []) {
      merge({ steer_id: s.steerId, author: s.author, text: s.text, applied: s.applied });
    }
    for (const s of this.streamMap()[tid]?.steers ?? []) {
      merge(s);
    }
    for (const s of this.localSteers()[tid] ?? []) {
      merge(s);
    }
    return [...byId.values()];
  });

  // Drawers, modals, and drag-and-drop state
  protected readonly diffRequest = signal<DiffRequest | undefined>(undefined);
  protected readonly mobileAsideOpen = signal(false);
  protected readonly previewTargetPage = signal<number | undefined>(undefined);
  protected readonly dragActive = signal(false);
  private dragDepth = 0;
  protected readonly inspecting = signal<CitationTarget | undefined>(undefined);
  protected readonly previewingFileId = signal<string | undefined>(undefined);
  protected readonly lineageMsgId = signal<string | undefined>(undefined);
  protected readonly lineageArtifactId = signal<string | undefined>(undefined);
  protected readonly sharing = signal<Message | undefined>(undefined);
  protected readonly threadRoot = signal<Message | undefined>(undefined);
  protected readonly inviting = signal(false);

  private liveHandle?: LiveHandle;
  private wsEpoch = 0;
  private wsMessages = new Map<string, Message>();
  private rapid4401Count = 0;
  private last4401At = 0;
  private reconnect4401Timer?: number;
  private typingIdleTimer?: number;
  private lastTypingPush = 0;

  private readonly feed = viewChild<ElementRef<HTMLElement>>("feed");
  private readonly composer = viewChild<SpaceComposerComponent>("composer");
  private readonly personalRenameInput = viewChild<ElementRef<HTMLInputElement>>("personalRenameInput");
  private readonly artifactDrawer = viewChild<{ confirmDiscardIfDirty: () => boolean }>("artDrawer");

  protected readonly scope = computed(
    () => SCOPE[this.viewSpace()?.kind ?? "personal"]!,
  );
  protected readonly kindLabel = computed(
    () =>
      ({
        personal: "Personal session",
        private: "Space",
        division: "Division space",
      })[this.viewSpace()?.kind ?? "personal"],
  );
  protected readonly myName = computed(() =>
    nameOf(this.viewSpace()?.people ?? [], this.me()),
  );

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
        this.spaceTasks.set(cached?.tasks ?? []);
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
        // Frame-0 presence: restore cached viewers or show self immediately while WS pushes fresh roster (~5ms).
        const selfId = this.me();
        const selfName = cached?.space ? nameOf(cached.space.people, selfId) : selfId;
        const seededPresence = cached?.presence?.length
          ? cached.presence.some((v) => v.principal_id === selfId)
            ? cached.presence
            : [{ principal_id: selfId, display_name: selfName }, ...cached.presence]
          : [{ principal_id: selfId, display_name: selfName }];
        this.presence.set(seededPresence);
        this.typers.set([]);
        this.streamMap.set({});
        this.activeRuns.set({});
        this.localSteers.set({});
        this.error.set(undefined);
        this.diffRequest.set(undefined);
        this.inspecting.set(undefined);
        this.previewingFileId.set(this.initialArtifactId());
        this.lineageMsgId.set(undefined);
        this.lineageArtifactId.set(undefined);
        this.sharing.set(undefined);
        this.inviting.set(false);
        this.threadRoot.set(undefined);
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
        if (u.presence) {
          this.presence.set(u.presence);
          setCachedSpace(id, { presence: u.presence }, this.wsEpoch);
        }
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
        const finishedIds = u.messages
          .filter((m) => m.kind === "agent" && m.task_id)
          .map((m) => m.task_id!);
        if (finishedIds.length) {
          this.streamMap.update((cur) => {
            const next = { ...cur };
            for (const tid of finishedIds) delete next[tid];
            return next;
          });
          this.localSteers.update((cur) => {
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
      const routeArt = this.initialArtifactId();
      untracked(() => {
        if (routeArt === this.previewingFileId()) return;
        if (routeArt) {
          this.diffRequest.set(undefined);
          this.inspecting.set(undefined);
          this.sharing.set(undefined);
          this.threadRoot.set(undefined);
        }
        this.previewingFileId.set(routeArt);
        this.previewTargetPage.set(undefined);
      });
    });
    effect(() => {
      this.messages().length;
      const streams = this.activeStreams();
      const steersLen = this.activeSteerBubbles().length;
      const streamChars = streams.reduce((n, s) => n + s.text.length + s.activities.length, 0) + steersLen;
      void streamChars;
      const el = this.feed()?.nativeElement;
      if (el) {
        const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
        if (nearBottom || this.messages().length <= 3) {
          setTimeout(() => el.scrollTo({ top: el.scrollHeight }));
        }
      }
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
      .spaceTasks(sid)
      .then((tasks) => {
        if (ep !== getCacheEpoch()) return;
        setCachedSpace(sid, { tasks }, ep);
        if (this.spaceId() === sid) this.spaceTasks.set(tasks);
      })
      .catch(() => undefined);

    void api
      .messages(sid)
      .then((msgs) => {
        if (ep !== getCacheEpoch()) return;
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
    this.wsMessages.clear();
    this.liveHandle?.reconnect();
    void api
      .spaceTasks(sid)
      .then((tasks) => {
        if (ep !== getCacheEpoch()) return;
        setCachedSpace(sid, { tasks }, ep);
        if (this.spaceId() === sid) this.spaceTasks.set(tasks);
      })
      .catch(() => undefined);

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
    const [s, f, m, b, t] = await Promise.all([
      api.space(sid),
      api.artifacts(sid),
      api.memories(sid).catch(() => [] as RoomMemory[]),
      api.channelBindings(sid).catch(() => [] as ChannelBinding[]),
      api.spaceTasks(sid).catch(() => [] as SpaceTaskSummary[]),
    ]);
    if (ep !== getCacheEpoch()) return;
    const effB = s.kind === "personal" ? [] : b;
    setCachedSpace(sid, { space: s, files: f, memories: m, bindings: effB, tasks: t }, ep);
    if (this.spaceId() !== sid) return;
    this.loadError.set(undefined);
    this.space.set(s);
    this.files.set(f);
    this.memories.set(m);
    this.bindings.set(effB);
    this.spaceTasks.set(t);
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
      this.previewingFileId()
    ) {
      return;
    }
    if (this.composer()?.dismissEscape()) {
      e.preventDefault();
      return;
    }
    if (this.inviting()) {
      e.preventDefault();
      this.inviting.set(false);
    } else if (this.sharing()) {
      e.preventDefault();
      this.sharing.set(undefined);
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

  protected notifyTyping(active: boolean) {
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

  protected authorLabel(pid: string): string {
    return nameOf(this.viewSpace()?.people ?? [], pid);
  }

  protected onRunUpdated(snap: TaskRunSnapshot) {
    this.activeRuns.update((cur) => ({ ...cur, [snap.taskId]: snap }));
    if (snap.steers.length) {
      this.localSteers.update((cur) => {
        const existing = cur[snap.taskId];
        if (!existing?.length) return cur;
        const appliedById = new Map(snap.steers.map((s) => [s.steerId, s.applied]));
        const nextList = existing.map((s) =>
          appliedById.get(s.steer_id) ? { ...s, applied: true } : s,
        );
        return { ...cur, [snap.taskId]: nextList };
      });
    }
    if (["done", "failed", "cancelled"].includes(snap.phase)) {
      this.streamMap.update((cur) => {
        if (!(snap.taskId in cur)) return cur;
        const next = { ...cur };
        delete next[snap.taskId];
        return next;
      });
    }
  }

  protected onComposerStopped(taskId: string) {
    this.activeRuns.update((cur) => ({
      ...cur,
      [taskId]: {
        taskId,
        phase: "cancelled",
        role: cur[taskId]?.role || "lead",
        steps: cur[taskId]?.steps ?? [],
        steers: cur[taskId]?.steers ?? [],
      },
    }));
    this.streamMap.update((cur) => {
      if (!(taskId in cur)) return cur;
      const next = { ...cur };
      delete next[taskId];
      return next;
    });
    this.activityChanged.emit();
  }

  protected onComposerSteered(ev: { taskId: string; steer: TaskSteer }) {
    const entry: StreamSteer = {
      steer_id: ev.steer.steerId,
      author: ev.steer.author,
      text: ev.steer.text,
      applied: Boolean(ev.steer.applied),
    };
    this.localSteers.update((cur) => {
      const list = cur[ev.taskId] ?? [];
      const idx = list.findIndex((x) => x.steer_id === entry.steer_id);
      const nextList =
        idx >= 0
          ? list.map((x, i) => (i === idx ? { ...x, applied: x.applied || entry.applied } : x))
          : [...list, entry];
      return { ...cur, [ev.taskId]: nextList };
    });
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
        steers: [],
        seq: 0,
        updatedAt: Date.now(),
      };
      const seq = ev.seq ?? 0;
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
        steers: [...(prev.steers ?? [])],
      };
      if (ev.kind === "snapshot") {
        next.text = ev.text ?? prev.text;
        next.thinking = ev.thinking ?? prev.thinking;
        if (ev.activities) next.activities = [...ev.activities];
        if (ev.steers) next.steers = [...ev.steers];
      } else if (ev.kind === "token") {
        if (typeof ev.text === "string") next.text = ev.text;
        else if (typeof ev.delta === "string") next.text = ev.reset ? ev.delta : prev.text + ev.delta;
      } else if (ev.kind === "thinking") {
        if (typeof ev.thinking === "string") next.thinking = ev.thinking;
        else if (typeof ev.delta === "string") next.thinking = ev.reset ? ev.delta : prev.thinking + ev.delta;
      } else if (ev.kind === "activity") {
        const sid = ev.step_id || ev.tool || String(next.activities.length);
        const idx = next.activities.findIndex((a) => a.step_id === sid);
        const existing = idx >= 0 ? next.activities[idx] : undefined;
        const item = {
          step_id: sid,
          tool: ev.tool || existing?.tool || "",
          label: ev.label || ev.tool || existing?.label || "",
          role: ev.role || existing?.role || next.role,
          status: ev.status || "running",
          ...(ev.args_preview || existing?.args_preview
            ? { args_preview: ev.args_preview || existing?.args_preview }
            : {}),
          ...(ev.detail ? { detail: ev.detail } : {}),
          ...(ev.error ? { error: ev.error } : {}),
        };
        if (idx >= 0) next.activities[idx] = item;
        else next.activities.push(item);
      } else if (ev.kind === "steer" && ev.steer_id) {
        const sidx = next.steers.findIndex((s) => s.steer_id === ev.steer_id);
        const prevS = sidx >= 0 ? next.steers[sidx] : undefined;
        const updatedS: StreamSteer = {
          steer_id: ev.steer_id,
          author: ev.author || prevS?.author || "",
          text: ev.text ?? prevS?.text ?? "",
          applied: Boolean(prevS?.applied) || Boolean(ev.applied),
        };
        if (sidx >= 0) next.steers[sidx] = updatedS;
        else next.steers.push(updatedS);
        if (updatedS.applied) {
          this.localSteers.update((lc) => {
            const list = lc[tid];
            if (!list?.length) return lc;
            return {
              ...lc,
              [tid]: list.map((x) => (x.steer_id === updatedS.steer_id ? { ...x, applied: true } : x)),
            };
          });
        }
      }
      return { ...cur, [tid]: next };
    });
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
    if (this.artifactDrawer()?.confirmDiscardIfDirty() === false) return;
    this.composer()?.stageArtifactForSandbox(a);
    this.closeFilePreview();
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
      this.composer()?.stageFiles(files);
    }
  }

  confirmDiscardIfDirty(): boolean {
    return this.artifactDrawer()?.confirmDiscardIfDirty() ?? true;
  }

  protected openFilePreview(target: string | DiffFileJump) {
    const artifactId = typeof target === "string" ? target : target.artifactId;
    const page = typeof target === "string" ? undefined : (target.page ?? undefined);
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
    this.artifactChange.emit(artifactId);
  }

  protected closeFilePreview() {
    const had = this.previewingFileId();
    this.previewingFileId.set(undefined);
    this.previewTargetPage.set(undefined);
    if (had) this.artifactChange.emit(undefined);
  }

  protected async rerunQuestion(prompt: string) {
    const cat = getCachedModels();
    const pref = cat ? loadThreadModelPref(this.me(), this.spaceId(), cat.provider) : undefined;
    await api.startRun(this.spaceId(), prompt, undefined, undefined, undefined, {
      model_id: pref?.modelId,
      thinking_level: pref?.thinkingLevel,
    });
  }

  protected openCitation(target: CitationTarget) {
    if (this.artifactDrawer()?.confirmDiscardIfDirty() === false) return;
    this.diffRequest.set(undefined);
    this.closeFilePreview();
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
    this.closeFilePreview();
    this.inspecting.set(undefined);
    this.threadRoot.set(undefined);
    this.sharing.set(m);
  }

  protected openThread(m: Message) {
    if (this.artifactDrawer()?.confirmDiscardIfDirty() === false) return;
    this.closeFilePreview();
    this.inspecting.set(undefined);
    this.sharing.set(undefined);
    this.threadRoot.set(m);
  }
}
