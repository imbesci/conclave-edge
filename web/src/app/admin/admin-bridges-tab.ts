import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  output,
  signal,
  untracked,
} from "@angular/core";

import { api, type ChannelBinding, type ChannelDelivery, type Space } from "../api";
import { dateTime } from "../ui";

@Component({
  selector: "conclave-admin-bridges-tab",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: "display: contents" },
  template: `
    @if (newBridgeSecret(); as sec) {
      <section class="card warn" style="display: flex; flex-direction: column; gap: 6px">
        <b>Save your bridge HMAC signing secret (shown once)</b>
        <div class="lbl">
          Webhook URL: <span class="mono">/api/bridges/{{ sec.provider }}/webhook</span>
        </div>
        <div class="mono" style="padding: 8px 10px; background: var(--bg); border-radius: 8px; user-select: all">
          {{ sec.secret }}
        </div>
        <div>
          <button class="btn small" type="button" (click)="newBridgeSecret.set(undefined)">Dismiss secret</button>
        </div>
      </section>
    }

    <section class="card" style="display: flex; flex-direction: column; gap: 12px">
      <h2 style="margin: 0; font-size: 16px; font-weight: 600">Bind Conclave space to Microsoft Teams or Slack</h2>
      <p class="lbl" style="margin: 0">
        Routes answers and multi-stage Adaptive Cards / Slack Block Kit approvals through Conclave's exact epoch, barrier, and flow-check guarantees. Personal workspaces cannot be bridged.
      </p>
      <div class="form-grid-3">
        <label class="field">
          Conclave space (division or private)
          <select class="field-select" [value]="brSpace()" (change)="brSpace.set($any($event.target).value)">
            @for (s of bridgeableSpaces(); track s.space_id) {
              <option [value]="s.space_id" [selected]="brSpace() === s.space_id">{{ s.kind === "division" ? "# " + s.name : s.name }} ({{ s.kind }})</option>
            }
          </select>
        </label>
        <label class="field">
          Provider
          <select class="field-select" [value]="brProvider()" (change)="brProvider.set($any($event.target).value)">
            <option value="teams" [selected]="brProvider() === 'teams'">Microsoft Teams (Adaptive Card v1.5)</option>
            <option value="slack" [selected]="brProvider() === 'slack'">Slack (Block Kit)</option>
          </select>
        </label>
        <label class="field">
          External channel ID
          <input [value]="brChannelId()" (input)="brChannelId.set($any($event.target).value)" placeholder="19:credit-desk@thread.tacv2 or C0123456" />
        </label>
      </div>
      <div class="form-grid-2">
        <label class="field">
          External channel display name
          <input [value]="brChannelName()" (input)="brChannelName.set($any($event.target).value)" placeholder="#credit-desk-teams" />
        </label>
        <label class="field">
          Outgoing webhook URL (HTTPS, optional in local dev)
          <input [value]="brWebhookUrl()" (input)="brWebhookUrl.set($any($event.target).value)" placeholder="https://hooks.slack.com/services/..." />
        </label>
      </div>
      <label class="field">
        Verified external user → Conclave principal map (one per line: external_user_id=u:principal)
        <textarea rows="3" class="field-area" [value]="brUsersText()" (input)="brUsersText.set($any($event.target).value)"
          placeholder="teams:aad:carol=u:carol&#10;teams:aad:dave=u:dave"></textarea>
      </label>
      <div style="display: flex; flex-wrap: wrap; gap: 16px; align-items: center">
        <label style="display: flex; align-items: center; gap: 6px; font-size: 13px">
          <input type="checkbox" [checked]="brPostAnswers()" (change)="brPostAnswers.set($any($event.target).checked)" />
          Post agent answers &amp; verified citations
        </label>
        <label style="display: flex; align-items: center; gap: 6px; font-size: 13px">
          <input type="checkbox" [checked]="brPostApprovals()" (change)="brPostApprovals.set($any($event.target).checked)" />
          Post interactive multi-stage approval cards
        </label>
        <button class="btn primary small" type="button"
          [disabled]="!brSpace() || !brChannelId().trim()" (click)="createBridge()">
          Create channel bridge
        </button>
      </div>
    </section>

    @for (b of bindings(); track b.binding_id) {
      <article class="card" style="display: flex; flex-direction: column; gap: 10px">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px">
          <div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
              <span class="pill done">{{ b.provider === "teams" ? "Teams" : "Slack" }}</span>
              <b>{{ b.external_channel_name || b.external_channel_id }}</b>
              <span class="lbl">→ {{ b.space_name || b.space_id }}</span>
              <span class="pill" [class.done]="b.enabled">{{ b.enabled ? "enabled" : "paused" }}</span>
            </div>
            <div class="lbl" style="margin-top: 4px">
              Channel <span class="mono">{{ b.external_channel_id }}</span>
              · mapped users: {{ mappedUserCount(b) }}
              · answers: {{ b.post_agent_answers ? "on" : "off" }}
              · approvals: {{ b.post_approvals ? "on" : "off" }}
            </div>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 8px">
            @for (extId of b.my_pending_links ?? []; track extId) {
              <button class="btn primary small" type="button" (click)="confirmMyLink(b, extId)">
                Confirm my link ({{ extId }})
              </button>
            }
            <button class="btn small" type="button" (click)="toggleDeliveries(b)">
              {{ openDeliveriesFor() === b.binding_id ? "Hide deliveries" : "Inspect cards" }}
            </button>
            @if (b.can_manage !== false) {
              <button class="btn small" type="button" (click)="rotateBridgeSecret(b)">Rotate secret</button>
              <button class="btn small" type="button" (click)="toggleBridge(b)">
                {{ b.enabled ? "Pause" : "Enable" }}
              </button>
              <button class="btn small" type="button" (click)="removeBridge(b)">Delete</button>
            }
          </div>
        </div>
        @if (openDeliveriesFor() === b.binding_id) {
          <div style="border-top: 1px solid var(--line); padding-top: 10px; display: flex; flex-direction: column; gap: 8px">
            @for (d of deliveriesForSelected(); track d.delivery_id) {
              <div class="person-row" style="align-items: flex-start; flex-direction: column; gap: 4px">
                <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px">
                  <span class="pill" [class.done]="d.status === 'delivered'">
                    {{ d.status === "recorded" ? "pending" : d.status }}
                  </span>
                  <span class="pill">{{ d.kind }}</span>
                  <span class="lbl">epoch {{ d.epoch }} · {{ whenDate(d.created_at) }}</span>
                  <span class="mono" style="font-size: 12px">{{ d.reference_id }}</span>
                </div>
                @if (d.error) {
                  <div class="lbl" style="color: var(--alert-ink)">{{ d.error }}</div>
                }
                <details style="width: 100%">
                  <summary class="lbl" style="cursor: pointer">View {{ d.provider === "teams" ? "Adaptive Card v1.5" : "Slack Block Kit" }} payload</summary>
                  <pre class="email-body" style="max-height: 220px; margin-top: 6px">{{ formatJson(d.card_payload) }}</pre>
                </details>
              </div>
            } @empty {
              <div class="lbl">No bridge deliveries recorded yet.</div>
            }
          </div>
        }
      </article>
    } @empty {
      <div class="card empty">No Teams or Slack channel bridges configured yet.</div>
    }
  `,
})
export class AdminBridgesTabComponent {
  readonly bindings = input<ChannelBinding[]>([]);
  readonly bridgeableSpaces = input<Space[]>([]);

  readonly reload = output<void>();
  readonly notice = output<string | undefined>();
  readonly error = output<string | undefined>();

  protected readonly whenDate = dateTime;
  protected readonly brSpace = signal("");
  protected readonly brProvider = signal<"teams" | "slack">("teams");
  protected readonly brChannelId = signal("");
  protected readonly brChannelName = signal("");
  protected readonly brWebhookUrl = signal("");
  protected readonly brUsersText = signal("");
  protected readonly brPostAnswers = signal(true);
  protected readonly brPostApprovals = signal(true);

  protected readonly openDeliveriesFor = signal<string | undefined>(undefined);
  protected readonly deliveriesForSelected = signal<ChannelDelivery[]>([]);
  protected readonly newBridgeSecret = signal<{ provider: string; secret: string } | undefined>(undefined);

  constructor() {
    effect(() => {
      const brList = this.bridgeableSpaces();
      untracked(() => {
        if (brList.length && !brList.some((s) => s.space_id === this.brSpace())) {
          this.brSpace.set(brList[0]!.space_id);
        }
      });
    });
  }

  protected mappedUserCount(b: ChannelBinding): number {
    return b.mapped_user_count ?? Object.keys(b.allowed_external_users ?? {}).length;
  }

  protected formatJson(obj: Record<string, any>): string {
    return JSON.stringify(obj ?? {}, null, 2);
  }

  protected async createBridge() {
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const allowed: Record<string, string> = {};
      for (const line of this.brUsersText().split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const eq = trimmed.indexOf("=");
        if (eq > 0) {
          const ext = trimmed.slice(0, eq).trim();
          const conclave = trimmed.slice(eq + 1).trim();
          if (ext && conclave) allowed[ext] = conclave;
        }
      }
      const created = await api.createChannelBinding({
        space_id: this.brSpace(),
        provider: this.brProvider(),
        external_channel_id: this.brChannelId().trim(),
        external_channel_name: this.brChannelName().trim() || this.brChannelId().trim(),
        webhook_url: this.brWebhookUrl().trim(),
        allowed_external_users: allowed,
        post_agent_answers: this.brPostAnswers(),
        post_approvals: this.brPostApprovals(),
      });
      if (created.signing_secret) {
        this.newBridgeSecret.set({ provider: created.provider, secret: created.signing_secret });
      }
      this.brChannelId.set("");
      this.brChannelName.set("");
      this.brWebhookUrl.set("");
      this.brUsersText.set("");
      this.notice.emit("Channel bridge created and WORM-audited.");
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async rotateBridgeSecret(b: ChannelBinding) {
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const res = await api.rotateChannelSecret(b.binding_id);
      this.newBridgeSecret.set({ provider: b.provider, secret: res.signing_secret });
      this.notice.emit("Bridge HMAC signing secret rotated (WORM-audited without secret plaintext).");
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async confirmMyLink(b: ChannelBinding, externalUserId: string) {
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      await api.confirmChannelLink(b.binding_id, externalUserId);
      this.notice.emit(`Confirmed your ${b.provider} link (${externalUserId}).`);
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async toggleBridge(b: ChannelBinding) {
    this.error.emit(undefined);
    try {
      await api.patchChannelBinding(b.binding_id, { enabled: !b.enabled });
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async removeBridge(b: ChannelBinding) {
    this.error.emit(undefined);
    try {
      await api.deleteChannelBinding(b.binding_id);
      if (this.openDeliveriesFor() === b.binding_id) {
        this.openDeliveriesFor.set(undefined);
        this.deliveriesForSelected.set([]);
      }
      this.notice.emit("Channel bridge deleted.");
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async toggleDeliveries(b: ChannelBinding) {
    if (this.openDeliveriesFor() === b.binding_id) {
      this.openDeliveriesFor.set(undefined);
      this.deliveriesForSelected.set([]);
      return;
    }
    this.error.emit(undefined);
    this.deliveriesForSelected.set([]);
    this.openDeliveriesFor.set(b.binding_id);
    try {
      const list = await api.channelDeliveries(b.binding_id);
      if (this.openDeliveriesFor() === b.binding_id) this.deliveriesForSelected.set(list);
    } catch (err) {
      if (this.openDeliveriesFor() === b.binding_id) this.error.emit((err as Error).message);
    }
  }
}
