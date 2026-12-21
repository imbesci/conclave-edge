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
  live,
  type Message,
  type Person,
  type Space,
  type SpaceDetail,
} from "./api";
import {
  CitationDrawerComponent,
  type CitationTarget,
} from "./citation-drawer";
import { MessageComponent, phaseOf, runState } from "./feed";
import { LineageModalComponent } from "./lineage-modal";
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
        <span style="overflow: hidden; text-overflow: ellipsis">{{ f.name }}</span>
        <button class="btn small" type="button" (click)="download(f)">Download</button>
      </div>
    } @empty {
      <div class="empty">Files agents export appear here.</div>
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
    IconComponent,
    LineageModalComponent,
    MessageComponent,
    AsideComponent,
  ],
  host: { style: "display: contents" },
  template: `
    @if (space(); as s) {
      <main class="main">
        <header class="head">
          <div>
            <h1>{{ s.kind === "personal" ? "My workspace" : (s.kind === "division" ? "# " + s.name : s.name) }}</h1>
            <div class="lbl" style="margin-top: 2px">
              {{ kindLabel() }} · {{ s.people.length }} {{ s.people.length === 1 ? "person" : "people" }}
              @if (s.kind !== "personal") { · epoch {{ s.current_epoch }} }
              @for (b of activeBindings(); track b.binding_id) {
                <span class="pill done" style="margin-left: 6px">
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
              <button class="btn small" type="button" (click)="inviting.set(true)">Invite</button>
            }
            @if (s.kind !== "personal") {
              <button class="btn small" type="button" (click)="leave()">Leave</button>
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
              (inspectCitation)="openCitation($event)" (rerun)="rerunQuestion($event)" />
          } @empty {
            <div class="empty">
              {{ s.kind === "personal" ? "Ask your personal agent anything." : "Nothing here yet. Ask @lead something, or say hello." }}
            </div>
          }
        </section>
        <div class="composer">
          <form (submit)="send($event, s.kind === 'personal')">
            <label class="sr-only" for="msg">Message</label>
            <input id="msg" [value]="draft()" (input)="draft.set($any($event.target).value)"
              [placeholder]="s.kind === 'personal' ? 'Ask your personal agent' : 'Message ' + s.name + ' · type @lead to ask the agents'" />
            @if (s.kind !== "personal") {
              <button class="btn" type="button" (click)="send($event, true)">Ask &#64;lead</button>
            }
            <button class="btn primary" type="submit">Send</button>
          </form>
          @if (error()) {
            <p class="error">{{ error() }}</p>
          }
          <p class="lbl" style="margin-top: 6px">Signed in as {{ myName() }}</p>
        </div>
      </main>

      @if (inspecting(); as cite) {
        <conclave-citation-drawer [target]="cite" (closed)="inspecting.set(undefined)"
          (openLineage)="inspecting.set(undefined); lineageMsgId.set($event)" />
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
                  <textarea rows="4" style="border: 1px solid #dddad2; border-radius: 8px; padding: 8px 10px; font: inherit; font-size: 13px"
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
        <conclave-aside [space]="s" [messages]="messages()" [files]="files()" [approvals]="approvals()" [me]="me()" (openTask)="openTask.emit($event)" />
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
        this.inspecting.set(undefined);
        this.sharing.set(undefined);
        this.threadRoot.set(undefined);
        this.load().catch(() => this.left.emit());
      });
      onCleanup(
        live(id, (u) => {
          this.approvals.set(u.approvals);
          if (!u.messages.length) return;
          this.messages.update((old) => {
            const byId = new Map(old.map((m) => [m.message_id, m]));
            for (const m of u.messages) byId.set(m.message_id, m);
            return [...byId.values()].sort((a, b) =>
              a.created_at.localeCompare(b.created_at),
            );
          });
          if (u.messages.some((m) => m.kind === "agent" || m.kind === "event"))
            void this.load();
        }),
      );
    });
    effect(() => {
      this.messages().length;
      const el = this.feed()?.nativeElement;
      if (el) setTimeout(() => el.scrollTo({ top: el.scrollHeight }));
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

  protected async send(e: Event, ask: boolean) {
    e.preventDefault();
    const text = this.draft().trim();
    if (!text) return;
    this.error.set(undefined);
    try {
      const mention = /^@(conclave|lead)\b\s*/i;
      if (ask || mention.test(text))
        await api.startRun(this.spaceId(), text.replace(mention, ""));
      else await api.post(this.spaceId(), text);
      this.draft.set("");
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async rerunQuestion(prompt: string) {
    await api.startRun(this.spaceId(), prompt);
  }

  protected openCitation(target: CitationTarget) {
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
