import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  output,
  signal,
  untracked,
} from "@angular/core";

import {
  api,
  getCachedModels,
  loadThreadModelPref,
  type Approval,
  type Artifact,
  type Message,
  type Person,
} from "../api";
import type { CitationTarget } from "../citation-drawer";
import { MessageComponent } from "../feed";

@Component({
  selector: "conclave-thread-drawer",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MessageComponent],
  host: { style: "display: contents" },
  template: `
    <aside class="drawer" aria-label="Thread">
      <div style="display: flex; justify-content: space-between; align-items: center">
        <h2 style="margin: 0; font-size: 15px; font-weight: 600">Thread</h2>
        <button class="btn small" type="button" aria-label="Close thread" (click)="closed.emit()">×</button>
      </div>
      <div style="font-size: 14px; padding-bottom: 10px; border-bottom: 1px solid var(--line)">
        {{ root().body["text"] }}
      </div>
      <div style="flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 12px">
        @for (r of replies(); track r.message_id) {
          <conclave-message [m]="r" [people]="people()" [me]="me()" [approvals]="approvals()" [files]="files()"
            [spaceKind]="spaceKind()" [inThread]="true" (openTask)="openTask.emit($event)"
            (pin)="pin.emit($event)" (compareRuns)="compareRuns.emit($event)"
            (inspectCitation)="inspectCitation.emit($event)" (openLineage)="openLineage.emit($event)" />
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
  `,
})
export class SpaceThreadDrawerComponent {
  readonly spaceId = input.required<string>();
  readonly spaceKind = input<"personal" | "private" | "division">("division");
  readonly root = input.required<Message>();
  readonly people = input<Person[]>([]);
  readonly me = input.required<string>();
  readonly approvals = input<Approval[]>([]);
  readonly files = input<Artifact[]>([]);

  readonly closed = output<void>();
  readonly openTask = output<string>();
  readonly pin = output<Message>();
  readonly compareRuns = output<{ playbookId: string; leftRunId: string; rightRunId: string }>();
  readonly inspectCitation = output<CitationTarget>();
  readonly openLineage = output<string>();
  readonly startRoom = output<void>();

  protected readonly replies = signal<Message[]>([]);
  protected readonly replyDraft = signal("");

  constructor() {
    effect((onCleanup) => {
      const sid = this.spaceId();
      const rootId = this.root().message_id;
      let cancelled = false;
      untracked(() => {
        this.replyDraft.set("");
        this.replies.set([]);
      });
      void api
        .messages(sid, rootId)
        .then((rows) => {
          if (!cancelled) this.replies.set(rows);
        })
        .catch(() => undefined);
      onCleanup(() => {
        cancelled = true;
      });
    });
  }

  protected async sendReply(e: Event) {
    e.preventDefault();
    const sid = this.spaceId();
    const rootId = this.root().message_id;
    const text = this.replyDraft().trim();
    if (!text) return;
    const mention = /^@(conclave|lead)\b\s*/i;
    if (mention.test(text)) {
      const cat = getCachedModels();
      const pref = cat ? loadThreadModelPref(this.me(), sid, cat.provider) : undefined;
      await api.startRun(sid, text.replace(mention, ""), rootId, undefined, undefined, {
        model_id: pref?.modelId,
        thinking_level: pref?.thinkingLevel,
      });
    } else {
      await api.post(sid, text, rootId);
    }
    this.replyDraft.set("");
    this.replies.set(await api.messages(sid, rootId));
  }
}
