import { ChangeDetectionStrategy, Component, effect, input, output, signal } from "@angular/core";

import { api, getCachedInbox, getCacheEpoch, setCachedInbox, type Approval, type InboxData } from "./api";
import { CitationDrawerComponent, type CitationTarget } from "./citation-drawer";
import { DiffDrawerComponent, type DiffRequest } from "./diff-drawer";
import { LineageModalComponent } from "./lineage-modal";
import { IconComponent, dateTime, formatApprovalAction, humanToolName, time } from "./ui";

@Component({
  selector: "conclave-inbox",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CitationDrawerComponent, DiffDrawerComponent, IconComponent, LineageModalComponent],
  host: {
    class: "main page-pad",
    "(window:keydown.escape)": "onEscape($event)",
  },
  template: `
    <div style="max-width: 680px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 16px">
      <div style="display: flex; justify-content: space-between; align-items: center">
        <h1 style="margin: 0; font-size: 24px; font-weight: 600">Inbox</h1>
        <span class="lbl">{{ displayName() }}</span>
      </div>

      @if (error()) {
        <div class="alert-box" role="alert">{{ error() }}</div>
      }

      <h2 class="inbox-sh">Needs you</h2>
      @if (!data()) {
        <div class="skel-card" aria-hidden="true">
          <span class="skel" style="height: 11px; width: 32%"></span>
          <span class="skel" style="height: 15px; width: 68%"></span>
          <span class="skel" style="height: 12px; width: 85%"></span>
        </div>
      } @else {
      @for (a of data()?.approvals ?? []; track a.approval_id) {
        <article class="card warn">
          <div class="lbl">
            {{ a.space_name || a.space_id }} ·
            @if ((a.stages?.length ?? 0) > 1) {
              Stage {{ (a.current_stage ?? 0) + 1 }} of {{ a.stages!.length }} ({{ a.stages![a.current_stage ?? 0]?.role }})
            } @else {
              Approval needed
            }
          </div>
          <div style="font-size: 16px; font-weight: 600; margin-top: 4px">
            {{ formatAction(a.summary["action"], a.tool) }}{{ a.summary["to"]?.length ? " to " + a.summary["to"].join(", ") : "" }}?
          </div>
          @if (a.summary["subject"]) {
            <div style="font-size: 14px; font-weight: 500; margin-top: 6px">{{ a.summary["subject"] }}</div>
          }
          @if (a.summary["path"]) {
            <div class="mono" style="font-size: 13px; margin-top: 4px">{{ a.summary["path"] }}</div>
          }
          <p style="margin: 6px 0 12px; font-size: 14px; color: var(--soft); line-height: 1.45">
            @if (a.tool === "actions.email_send") {
              Sends with your authority. Every recipient can read every source.
            } @else {
              Requires your policy sign-off before execution proceeds.
            }
          </p>
          <div style="display: flex; flex-wrap: wrap; gap: 8px">
            <button class="btn primary" type="button" [disabled]="busy() === a.approval_id" (click)="decide(a, true)">Approve</button>
            <button class="btn" type="button" [disabled]="busy() === a.approval_id" (click)="decide(a, false)">Decline</button>
            <button class="btn" type="button" (click)="previewing.set(a)">{{ a.tool === "actions.email_send" ? "Preview email" : "Inspect details" }}</button>
          </div>
        </article>
      } @empty {
        <div class="card empty">Nothing waiting on your approval.</div>
      }
      }

      <h2 class="inbox-sh">Material brief changes</h2>
      @if (!data()) {
        <div class="skel-card" aria-hidden="true">
          <span class="skel" style="height: 12px; width: 42%"></span>
          <span class="skel" style="height: 13px; width: 78%"></span>
        </div>
      } @else {
      @for (al of data()?.alerts ?? []; track al.run_id) {
        <article class="card" style="display: flex; flex-direction: column; gap: 8px">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <span class="pill done">{{ al.trigger_kind === "scheduled" ? "Scheduled brief" : "Playbook diff" }}</span>
              <span class="lbl">{{ al.space_name }} · {{ whenDate(al.completed_at) }}</span>
            </div>
            <div style="display: flex; gap: 6px; align-items: center">
              @if (al.previous_run_id) {
                <button class="btn small" type="button" (click)="comparing.set({ kind: 'playbook_runs', playbookId: al.playbook_id, leftRunId: al.previous_run_id!, rightRunId: al.run_id })">
                  <conclave-icon name="compare" [size]="13" />Compare runs
                </button>
              }
              <button class="btn small" type="button" (click)="openSpace.emit(al.space_id)">Open room</button>
            </div>
          </div>
          <button type="button" class="inbox-alert-body" (click)="openSpace.emit(al.space_id)">
            <div style="font-size: 15px; font-weight: 600">{{ al.playbook_name }}</div>
            @if (al.diff?.reasons?.length) {
              <div style="font-size: 13px; color: var(--accent-ink); margin-top: 4px">{{ al.diff.reasons!.join(" · ") }}</div>
            }
            <p style="margin: 4px 0 0; font-size: 14px; color: var(--soft); white-space: pre-wrap">{{ al.text }}</p>
          </button>
        </article>
      } @empty {
        <div class="card empty">No material changes from scheduled briefs in the last 72 hours.</div>
      }
      }

      <h2 class="inbox-sh">Finished</h2>
      @if (!data()) {
        @for (_ of [1, 2]; track _) {
          <div class="skel-card" aria-hidden="true">
            <span class="skel" style="height: 11px; width: 28%"></span>
            <span class="skel" style="height: 14px; width: 55%"></span>
            <span class="skel" style="height: 12px; width: 90%"></span>
          </div>
        }
      } @else {
      @for (f of data()?.finished ?? []; track f.message_id) {
        <button class="card inbox-card" type="button" (click)="openSpace.emit(f.space_id)">
          <div class="lbl">{{ f.space_name }} · {{ when(f.created_at) }}</div>
          <div style="font-size: 15px; font-weight: 600; margin-top: 4px">{{ f.note || "Agent answer ready" }}</div>
          <p style="margin: 4px 0 0; font-size: 14px; color: var(--soft); white-space: pre-wrap">{{ f.text }}</p>
        </button>
      } @empty {
        <div class="card empty">Finished agent tasks appear here.</div>
      }
      }

      <h2 class="inbox-sh">Mentions</h2>
      @if (!data()) {
        <div class="skel-card" aria-hidden="true">
          <span class="skel" style="height: 11px; width: 34%"></span>
          <span class="skel" style="height: 13px; width: 72%"></span>
        </div>
      } @else {
      @for (m of data()?.mentions ?? []; track m.message_id) {
        <button class="card inbox-card" type="button" (click)="openSpace.emit(m.space_id)">
          <div class="lbl">{{ m.space_name }} · {{ when(m.created_at) }}</div>
          <p style="margin: 4px 0 0; font-size: 14px; line-height: 1.45">
            <b>{{ m.author_name }}:</b> {{ m.text }}
          </p>
        </button>
      } @empty {
        <div class="card empty">No recent mentions.</div>
      }
      }
    </div>

    @if (previewing(); as a) {
      <div class="overlay" role="dialog" aria-modal="true" aria-label="Preview email" (click)="previewing.set(undefined)">
        <div class="dialog" style="max-width: 580px" (click)="$event.stopPropagation()">
          <div style="display: flex; justify-content: space-between; align-items: center">
            <h2 style="display: flex; align-items: center; gap: 8px">
              <conclave-icon [name]="a.tool === 'actions.email_send' ? 'mail' : 'shield'" color="var(--warn-ink)" />
              {{ a.tool === "actions.email_send" ? "Email preview" : "Approval details" }}
            </h2>
            <button class="btn small" type="button" (click)="previewing.set(undefined)">×</button>
          </div>
          @if (a.tool === "actions.email_send") {
            <div class="lbl"><b>To:</b> {{ (a.summary["to"] || []).join(", ") }}</div>
            <div class="lbl"><b>Subject:</b> {{ a.summary["subject"] || "(no subject)" }}</div>
          } @else {
            <div class="lbl"><b>Tool:</b> {{ formatTool(a.tool) }}</div>
          }
          @if (a.summary["integrity"] === "untrusted_data_read") {
            <div class="lbl" style="color: var(--warn-ink)">Generated after reading external data — inspect carefully before approving.</div>
          }
          <pre class="email-body">{{ a.summary["body"] || a.summary["preview"] || formatArgs(a.summary["args"] || a.summary) }}</pre>
          <div class="actions">
            <button class="btn" type="button" (click)="previewing.set(undefined)">Close</button>
            <button class="btn" type="button" [disabled]="busy() === a.approval_id" (click)="decide(a, false, true)">Decline</button>
            <button class="btn primary" type="button" [disabled]="busy() === a.approval_id" (click)="decide(a, true, true)">
              {{ a.tool === "actions.email_send" ? "Approve & send" : "Approve" }}
            </button>
          </div>
        </div>
      </div>
    }
    @if (comparing(); as req) {
      <conclave-diff-drawer [request]="req" (closed)="comparing.set(undefined)"
        (inspectCitation)="comparing.set(undefined); inspecting.set($event)" />
    }
    @if (inspecting(); as cite) {
      <div class="overlay" (click)="inspecting.set(undefined)">
        <div class="citation-modal-shell" (click)="$event.stopPropagation()">
          <conclave-citation-drawer [target]="cite" (closed)="inspecting.set(undefined)"
            (openLineage)="inspecting.set(undefined); lineageMsgId.set($event)" />
        </div>
      </div>
    }
    @if (lineageMsgId(); as mid) {
      <conclave-lineage-modal [messageId]="mid" (closed)="lineageMsgId.set(undefined)" />
    }
  `,
})
export class InboxViewComponent {
  readonly displayName = input.required<string>();
  readonly openSpace = output<string>();

  protected readonly data = signal<InboxData | undefined>(getCachedInbox());
  protected readonly busy = signal<string | undefined>(undefined);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly previewing = signal<Approval | undefined>(undefined);
  protected readonly comparing = signal<DiffRequest | undefined>(undefined);
  protected readonly inspecting = signal<CitationTarget | undefined>(undefined);
  protected readonly lineageMsgId = signal<string | undefined>(undefined);
  protected readonly when = time;
  protected readonly whenDate = dateTime;
  protected readonly formatAction = formatApprovalAction;
  protected readonly formatTool = humanToolName;
  protected formatArgs(val: unknown) {
    try {
      return JSON.stringify(val, null, 2);
    } catch {
      return String(val ?? "");
    }
  }

  protected onEscape(e: Event) {
    if (this.previewing()) {
      e.preventDefault();
      this.previewing.set(undefined);
    } else if (this.inspecting()) {
      e.preventDefault();
      this.inspecting.set(undefined);
    } else if (this.lineageMsgId()) {
      e.preventDefault();
      this.lineageMsgId.set(undefined);
    }
  }

  constructor() {
    effect((onCleanup) => {
      let stop = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = async () => {
        const ep = getCacheEpoch();
        try {
          const d = await api.inbox();
          if (!stop && ep === getCacheEpoch()) {
            this.data.set(d);
            setCachedInbox(d, ep);
          }
        } catch {
          /* retry next tick */
        }
        if (!stop) timer = setTimeout(tick, 4000);
      };
      void tick();
      onCleanup(() => {
        stop = true;
        clearTimeout(timer);
      });
    });
  }

  protected async decide(a: Approval, allow: boolean, closeModal = false) {
    this.busy.set(a.approval_id);
    this.error.set(undefined);
    const ep = getCacheEpoch();
    try {
      await api.decide(a.approval_id, allow);
      const fresh = await api.inbox();
      if (ep === getCacheEpoch()) {
        this.data.set(fresh);
        setCachedInbox(fresh, ep);
      }
      if (closeModal) this.previewing.set(undefined);
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.busy.set(undefined);
    }
  }
}
