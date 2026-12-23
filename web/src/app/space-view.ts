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
  type Approval,
  type Artifact,
  type ChannelBinding,
  type FilePreview,
  live,
  type Message,
  type Person,
  type Space,
  type SpaceDetail,
  type StreamDraft,
  type StreamEvent,
  type UploadedFile,
} from "./api";
import {
  CitationDrawerComponent,
  type CitationTarget,
} from "./citation-drawer";
import { LiveStreamCardComponent, MessageComponent, phaseOf, runState } from "./feed";
import { HlmBadgeDirective, HlmButtonDirective } from "./hlm";
import { LineageModalComponent } from "./lineage-modal";
import { AvatarComponent, formatBytes, IconComponent, nameOf } from "./ui";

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
  imports: [AvatarComponent, TaskRowComponent],
  host: {
    class: "aside",
    role: "complementary",
    "aria-label": "Space activity",
  },
  template: `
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
    <h2>Files</h2>
    @for (f of files(); track f.artifact_id) {
      <div class="row">
        <button class="link-btn" type="button" style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text)"
          (click)="f.uploaded_by ? preview.emit(f.artifact_id) : download(f)" [title]="f.name">
          {{ f.name }}
        </button>
        <button class="btn small" type="button" (click)="download(f)">↓</button>
      </div>
    } @empty {
      <div class="empty">Drop PDF, Excel, or CSV files here, or export from agents.</div>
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
    @for (p of space().people; track p.principal_id) {
      <div class="row">
        <conclave-avatar [pid]="p.principal_id" [name]="p.display_name" />
        {{ p.display_name }}{{ p.principal_id === me() ? " (you)" : "" }}
      </div>
    }
  `,
})
export class AsideComponent {
  readonly space = input.required<SpaceDetail>();
  readonly messages = input.required<Message[]>();
  readonly files = input.required<Artifact[]>();
  readonly approvals = input<Approval[]>([]);
  readonly me = input.required<string>();
  readonly openTask = output<string>();
  readonly preview = output<string>();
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

  protected approverName(id: string) {
    return nameOf(this.space().people, id);
  }

  protected download(f: Artifact) {
    void api.download(f).catch(() => undefined);
  }
}

@Component({
  selector: "conclave-space",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AvatarComponent,
    CitationDrawerComponent,
    HlmBadgeDirective,
    HlmButtonDirective,
    IconComponent,
    LineageModalComponent,
    LiveStreamCardComponent,
    MessageComponent,
    AsideComponent,
  ],
  host: { style: "display: contents" },
  template: `
    @if (space(); as s) {
      <main class="main drop-host"
        (dragenter)="onDragEnter($event)"
        (dragover)="onDragOver($event)"
        (dragleave)="onDragLeave($event)"
        (drop)="onDrop($event)">
        @if (dragActive()) {
          <div class="drop-overlay" aria-live="polite">
            <div class="drop-box">
              <conclave-icon name="upload" color="var(--brand-accent)" [size]="28" />
              <b>Drop files to share with {{ s.kind === "personal" ? "your workspace" : s.name }}</b>
              <span class="lbl">PDF, Excel (.xlsx), CSV, Markdown, TXT, or JSON · up to 15 MB</span>
            </div>
          </div>
        }
        <header class="head">
          <div>
            <h1>{{ s.kind === "personal" ? "My workspace" : (s.kind === "division" ? "# " + s.name : s.name) }}</h1>
            <div class="lbl" style="margin-top: 2px">
              {{ kindLabel() }} · {{ s.people.length }} {{ s.people.length === 1 ? "person" : "people" }}
              @if (s.kind !== "personal") { · epoch {{ s.current_epoch }} }
              @for (b of activeBindings(); track b.binding_id) {
                <span hlmBadge variant="success" class="ml-1.5">
                  {{ b.provider === "teams" ? "Teams" : "Slack" }} · {{ b.external_channel_name || b.external_channel_id }}
                </span>
              }
            </div>
          </div>
          <div style="display: flex; align-items: center; gap: 8px">
            @for (p of s.people.slice(0, 6); track p.principal_id) {
              <conclave-avatar [pid]="p.principal_id" [name]="p.display_name" />
            }
            @if (s.kind === "private") {
              <button hlmBtn variant="outline" size="sm" type="button" (click)="inviting.set(true)">Invite</button>
            }
            @if (s.kind !== "personal") {
              <button hlmBtn variant="ghost" size="sm" type="button" (click)="leave()">Leave</button>
            }
          </div>
        </header>
        <div class="scope" [class.personal]="s.kind === 'personal'" role="note">
          <b><conclave-icon name="shield" />{{ scope()[0] }}</b>
          <p>{{ scope()[1] }}</p>
        </div>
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
          @for (m of messages(); track m.message_id) {
            <conclave-message [m]="m" [people]="s.people" [me]="me()" [approvals]="approvals()" [files]="files()"
              [spaceKind]="s.kind" (openTask)="openTask.emit($event)" (share)="openShare($event)"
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
          @for (st of activeStreams(); track st.task_id) {
            <conclave-stream-card [draft]="st" (openTask)="openTask.emit($event)" />
          }
        </section>
        <div class="composer">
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
          <form (submit)="send($event, s.kind === 'personal')">
            <input #fileInput type="file" multiple accept=".pdf,.xlsx,.csv,.md,.txt,.json" style="display: none"
              (change)="onFilePicked($event)" />
            <button hlmBtn variant="ghost" size="icon" type="button" title="Attach PDF, Excel, CSV, or Markdown"
              aria-label="Attach file" [disabled]="uploading()" (click)="fileInput.click()">
              <conclave-icon name="paperclip" [size]="16" />
            </button>
            <label class="sr-only" for="msg">Message</label>
            <textarea id="msg" rows="1" class="composer-area"
              [value]="draft()"
              (input)="onDraftInput($event)"
              (keydown)="onComposerKeydown($event, s.kind === 'personal')"
              (paste)="onComposerPaste($event)"
              [placeholder]="s.kind === 'personal' ? 'Ask your personal agent · drop or paste PDF/Excel files' : 'Message ' + s.name + ' · type @lead or drop PDF/Excel files'"></textarea>
            @if (s.kind !== "personal") {
              <button hlmBtn variant="outline" size="sm" type="button" [disabled]="sending()" (click)="send($event, true)">Ask &#64;lead</button>
            }
            <button hlmBtn variant="default" size="sm" type="submit" [disabled]="sending()">{{ sending() ? "Sending…" : "Send" }}</button>
          </form>
          @if (error()) {
            <p class="error">{{ error() }}</p>
          }
          <p class="lbl" style="margin-top: 6px">Signed in as {{ myName() }} · Enter to send · Shift+Enter for new line</p>
        </div>
      </main>

      @if (inspecting(); as cite) {
        <conclave-citation-drawer [target]="cite" (closed)="inspecting.set(undefined)"
          (openLineage)="inspecting.set(undefined); lineageMsgId.set($event)" />
      } @else if (previewingFileId()) {
        <aside class="drawer" role="dialog" aria-label="Uploaded file preview" style="width: 460px; max-width: 92vw">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px">
            <h2 style="margin: 0; font-size: 16px; font-weight: 600; display: flex; align-items: center; gap: 8px">
              <conclave-icon name="file" color="var(--brand-accent)" />Room file
            </h2>
            <button class="btn small" type="button" aria-label="Close" (click)="closeFilePreview()">×</button>
          </div>
          @if (filePreviewError()) {
            <div class="alert-box">{{ filePreviewError() }}</div>
          } @else if (filePreview(); as fp) {
            <div class="card" style="padding: 14px; display: flex; flex-direction: column; gap: 8px">
              <div style="font-size: 15px; font-weight: 600">{{ fp.name }}</div>
              <div class="lbl">
                {{ fp.kind.toUpperCase() }}
                @if (fp.page_count) { · {{ fp.page_count }} {{ fp.kind === 'xlsx' ? 'sheets' : 'pages' }} }
                @if (fp.size_bytes) { · {{ fmtBytes(fp.size_bytes) }} }
                · epoch {{ fp.epoch }}
              </div>
              <div>
                <button class="btn small" type="button" (click)="downloadPreview(fp)">↓ Download original</button>
              </div>
            </div>
            <div style="display: flex; flex-direction: column; gap: 10px">
              @for (ch of fp.chunks; track ch.chunk_id) {
                <div class="card" style="padding: 12px">
                  <div class="lbl" style="font-weight: 600; margin-bottom: 6px">
                    {{ ch.heading || (ch.page ? 'Page ' + ch.page : 'Section ' + (ch.ord + 1)) }}
                  </div>
                  <div style="font-size: 13px; line-height: 1.55; white-space: pre-wrap; max-height: 240px; overflow-y: auto">{{ ch.text }}</div>
                </div>
              } @empty {
                <div class="empty">No text passages extracted (download original or analyze via sandbox).</div>
              }
            </div>
          } @else {
            <div class="lbl">Loading file preview…</div>
          }
        </aside>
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
        <conclave-aside [space]="s" [messages]="messages()" [files]="files()" [approvals]="approvals()" [me]="me()" (openTask)="openTask.emit($event)" (preview)="openFilePreview($event)" />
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
      @if (lineageMsgId(); as mid) {
        <conclave-lineage-modal [messageId]="mid" (closed)="lineageMsgId.set(undefined)" />
      }
    } @else {
      <main class="main"><div class="welcome">Loading…</div></main>
    }
  `,
})
export class SpaceViewComponent {
  readonly spaceId = input.required<string>();
  readonly me = input.required<string>();
  readonly allSpaces = input<Space[]>([]);
  readonly left = output<void>();
  readonly openTask = output<string>();
  readonly openSpace = output<string>();
  readonly startRoom = output<void>();

  protected readonly space = signal<SpaceDetail | undefined>(undefined);
  protected readonly messages = signal<Message[]>([]);
  protected readonly approvals = signal<Approval[]>([]);
  protected readonly files = signal<Artifact[]>([]);
  protected readonly bindings = signal<ChannelBinding[]>([]);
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

  // Upload & preview state
  protected readonly pendingFiles = signal<UploadedFile[]>([]);
  protected readonly uploading = signal(false);
  protected readonly sending = signal(false);
  protected readonly dragActive = signal(false);
  private dragDepth = 0;
  protected readonly previewingFileId = signal<string | undefined>(undefined);
  protected readonly filePreview = signal<FilePreview | undefined>(undefined);
  protected readonly filePreviewError = signal<string | undefined>(undefined);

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

  protected readonly scope = computed(
    () => SCOPE[this.space()?.kind ?? "personal"]!,
  );
  protected readonly kindLabel = computed(
    () =>
      ({
        personal: "Personal",
        private: "Private room",
        division: "Division space",
      })[this.space()!.kind],
  );
  protected readonly myName = computed(() =>
    nameOf(this.space()?.people ?? [], this.me()),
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
        this.messages.set([]);
        this.space.set(undefined);
        this.bindings.set([]);
        this.streamMap.set({});
        this.pendingFiles.set([]);
        this.inspecting.set(undefined);
        this.previewingFileId.set(undefined);
        this.filePreview.set(undefined);
        this.sharing.set(undefined);
        this.threadRoot.set(undefined);
        this.load().catch(() => this.left.emit());
      });
      const stopLive = live(id, (u) => {
        if (u.reconnected) {
          // Reset client drafts on WS reconnect so stale cards vanish; active tasks re-populate via SSE snapshots (M9).
          this.streamMap.set({});
        }
        if (u.stream) this.applyStreamEvent(u.stream);
        if (u.approvals) this.approvals.set(u.approvals);
        if (u.files) this.files.set(u.files);
        if (!u.messages?.length) return;
        this.messages.update((old) => {
          const byId = new Map(old.map((m) => [m.message_id, m]));
          for (const m of u.messages!) byId.set(m.message_id, m);
          return [...byId.values()].sort((a, b) =>
            a.created_at.localeCompare(b.created_at),
          );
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
        if (u.messages.some((m) => m.kind === "agent" || m.kind === "event"))
          void this.load();
      });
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
        stopLive();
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

  async load() {
    const sid = this.spaceId();
    const [s, f, b] = await Promise.all([
      api.space(sid),
      api.artifacts(sid),
      api.channelBindings(sid).catch(() => [] as ChannelBinding[]),
    ]);
    if (this.spaceId() !== sid) return;
    this.space.set(s);
    this.files.set(f);
    this.bindings.set(s.kind === "personal" ? [] : b);
  }

  protected leave() {
    void api.leave(this.spaceId()).then(() => this.left.emit());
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
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }

  protected onComposerKeydown(e: KeyboardEvent, personal: boolean) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void this.send(e, personal);
    }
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
    this.error.set(undefined);
    const skipped = Math.max(0, files.length - 5);
    this.uploading.set(true);
    try {
      for (const f of files.slice(0, 5)) {
        const uploaded = await api.uploadFile(this.spaceId(), f, { postMessage: postDirectly });
        if (!postDirectly) {
          this.pendingFiles.update((list) => [...list, uploaded]);
        }
      }
      await this.load();
      if (skipped > 0) {
        this.error.set(`Uploaded the first 5 files (${skipped} extra ${skipped === 1 ? "file was" : "files were"} skipped).`);
      }
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.uploading.set(false);
    }
  }

  protected async openFilePreview(artifactId: string) {
    this.inspecting.set(undefined);
    this.sharing.set(undefined);
    this.threadRoot.set(undefined);
    this.previewingFileId.set(artifactId);
    this.filePreview.set(undefined);
    this.filePreviewError.set(undefined);
    try {
      const fp = await api.previewFile(this.spaceId(), artifactId);
      if (this.previewingFileId() === artifactId) this.filePreview.set(fp);
    } catch (err) {
      if (this.previewingFileId() === artifactId) {
        this.filePreviewError.set((err as Error).message || "Could not load file preview.");
      }
    }
  }

  protected closeFilePreview() {
    this.previewingFileId.set(undefined);
    this.filePreview.set(undefined);
    this.filePreviewError.set(undefined);
  }

  protected downloadPreview(fp: FilePreview) {
    void api.download({ artifact_id: fp.artifact_id, name: fp.name }).catch(() => undefined);
  }

  protected async send(e: Event, ask: boolean) {
    e.preventDefault();
    if (this.sending()) return;
    const text = this.draft().trim();
    const staged = this.pendingFiles();
    if (!text && !staged.length) return;
    this.sending.set(true);
    this.error.set(undefined);
    const attIds = staged.map((f) => f.artifact_id);
    const sentSet = new Set(attIds);
    try {
      const mention = /^@(conclave|lead)\b\s*/i;
      const effectiveText = text || `Analyze ${staged.map((f) => f.name).join(", ")}`;
      if (ask || mention.test(effectiveText) || attIds.length > 0) {
        await api.startRun(this.spaceId(), effectiveText.replace(mention, ""), undefined, attIds);
      } else {
        await api.post(this.spaceId(), effectiveText);
      }
      this.draft.set("");
      // Only remove the files that were actually sent, preserving any uploaded mid-request (L3).
      if (sentSet.size > 0) {
        this.pendingFiles.update((list) => list.filter((f) => !sentSet.has(f.artifact_id)));
      }
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.sending.set(false);
    }
  }

  protected async rerunQuestion(prompt: string) {
    await api.startRun(this.spaceId(), prompt);
  }

  protected openCitation(target: CitationTarget) {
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
    await api.startRun(target, prompt);
    this.closeShare();
    this.openSpace.emit(target);
  }

  protected async openThread(m: Message) {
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
