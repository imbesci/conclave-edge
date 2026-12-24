import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
  untracked,
} from "@angular/core";

import {
  api,
  type ConnectorConfig,
  type PlatformConfig,
  type ProviderSecretStatus,
} from "../api";

@Component({
  selector: "conclave-admin-platform-tab",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: "display: contents" },
  template: `
    @if (!platform()) {
      <div class="skel-card" aria-hidden="true">
        <span class="skel" style="height: 16px; width: 42%"></span>
        <span class="skel" style="height: 32px; width: 100%"></span>
        <span class="skel" style="height: 32px; width: 100%"></span>
      </div>
    } @else if (platform(); as pc) {
      <section class="card" [class.warn]="pc.actions_frozen" style="display: flex; flex-direction: column; gap: 12px">
        <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px">
          <div>
            <h2 style="margin: 0; font-size: 15px; font-weight: 600">Emergency kill-switches &amp; model routing</h2>
            <div class="lbl">
              Config v{{ pc.version }} · Active runtime: <b>{{ activeProviderLabel() }}</b> · outbound actions are <b>{{ pc.actions_frozen ? "FROZEN" : "active" }}</b>
            </div>
          </div>
          <button class="btn small" [class.primary]="!pc.actions_frozen" type="button" (click)="toggleActionsFreeze(pc)">
            {{ pc.actions_frozen ? "Unfreeze outbound actions" : "Freeze all outbound actions" }}
          </button>
        </div>
        @if (isPlatform() && openrouterSecret()?.configured && pc.model_provider !== "openrouter") {
          <div class="safe-note" style="margin: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; border-color: var(--warn-line); background: var(--warn-bg); color: var(--warn-ink)">
            <span>
              <b>OpenRouter key saved ({{ openrouterSecret()?.hint }})</b>, but agent calls are still using <b>{{ activeProviderLabel() }}</b>.
              Activate OpenRouter so new runs use it.
            </span>
            <button class="btn primary small" type="button" [disabled]="platBusy()" (click)="activateOpenRouter()">
              {{ platBusy() ? "Activating…" : "Activate OpenRouter" }}
            </button>
          </div>
        }
        @if (isPlatform()) {
          <div class="form-grid-2" style="border-top: 1px solid var(--line); padding-top: 12px">
            <label class="field">
              Model provider (live switch, no pod restart)
              <select class="field-select" [value]="modelProvider()" (change)="onProviderChange($any($event.target).value)">
                <option value="" [selected]="modelProvider() === ''">Environment default</option>
                <option value="openrouter" [selected]="modelProvider() === 'openrouter'">OpenRouter (any model ID)</option>
                <option value="bedrock" [selected]="modelProvider() === 'bedrock'">Amazon Bedrock</option>
                <option value="scripted" [selected]="modelProvider() === 'scripted'">Scripted (local demo)</option>
              </select>
            </label>
            <label class="field">
              Lead model ID
              <input [value]="leadModel()" (input)="leadModel.set($any($event.target).value)"
                [placeholder]="modelProvider() === 'openrouter' ? 'e.g. anthropic/claude-sonnet-4.5 or openai/gpt-4o' : 'e.g. us.anthropic.claude-sonnet-4-5-20250929-v1:0'" />
            </label>
            <label class="field">
              Specialist model ID (optional)
              <input [value]="specModel()" (input)="specModel.set($any($event.target).value)" placeholder="inherit lead model" />
            </label>
            <label class="field">
              Max concurrent tasks per room
              <input type="number" min="1" max="50" [value]="maxConc()" (input)="setMaxConc($any($event.target).value)" />
            </label>
          </div>
          <label class="field">
            Audit reason (optional)
            <input [value]="platReason()" (input)="platReason.set($any($event.target).value)" placeholder="Optional — defaults to 'Updated model routing via Admin Console'" />
          </label>
          <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px">
            <button class="btn primary small" type="button" [disabled]="platBusy()" (click)="savePlatformConfig()">
              {{ platBusy() ? "Applying…" : "Apply platform config" }}
            </button>
            @if (hasUnsavedPlatformChanges()) {
              <span class="pill" style="border-color: var(--warn-line); background: var(--warn-bg); color: var(--warn-ink)">Unsaved changes</span>
            }
            @if (modelProvider() === "openrouter" && !openrouterSecret()?.configured) {
              <span class="lbl">Save an OpenRouter API key below before running prompts.</span>
            }
          </div>

          <div style="border-top: 1px solid var(--line); padding-top: 12px; display: flex; flex-direction: column; gap: 10px">
            <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px">
              <div>
                <b style="font-size: 13.5px">OpenRouter API key</b>
                <div class="lbl">Encrypted at rest with AES-256-GCM · write-only (never returned in plaintext or WORM logs)</div>
              </div>
              @if (openrouterSecret(); as sec) {
                @if (sec.configured) {
                  <span class="pill done">
                    {{ sec.source === "stored" ? "Stored secret" : "Env var" }} · {{ sec.hint }}
                  </span>
                } @else {
                  <span class="pill">Not configured</span>
                }
              }
            </div>
            <form style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center" (submit)="saveOpenRouterKey($event)">
              <input type="password" autocomplete="new-password"
                style="flex: 1 1 200px; min-width: 0; height: 34px; border: 1px solid var(--line-strong); border-radius: 7px; padding: 0 10px; font: inherit; font-size: 12.5px; background: var(--card); color: var(--text)"
                [value]="openrouterKeyInput()" (input)="openrouterKeyInput.set($any($event.target).value)"
                placeholder="sk-or-v1-…" aria-label="OpenRouter API key" />
              <button class="btn primary small" type="submit" [disabled]="secretBusy() || openrouterKeyInput().trim().length < 8">
                {{ secretBusy() ? "Saving…" : "Save key" }}
              </button>
              @if (openrouterSecret()?.source === "stored") {
                <button class="btn small" type="button" [disabled]="secretBusy()" (click)="clearOpenRouterKey()">
                  Clear stored key
                </button>
              }
            </form>
          </div>
        }
      </section>

      <h2 class="inbox-sh">MCP Connector Registry</h2>
      @for (c of connectors(); track c.server_id) {
        <article class="card" style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px">
          <div>
            <b>{{ c.display_name }}</b> <span class="mono">({{ c.server_id }})</span>
            <span class="pill" [class.done]="c.enabled" style="margin-left: 8px">{{ c.enabled ? "enabled" : "disabled" }}</span>
            <div class="lbl" style="margin-top: 4px">
              Rollout: {{ c.rollout_scope }} · replay-safe tools: <span class="mono">{{ c.replay_safe_tools.join(", ") || "none" }}</span>
            </div>
          </div>
          @if (isPlatform()) {
            <button class="btn small" type="button" (click)="toggleConnector(c)">
              {{ c.enabled ? "Disable connector" : "Enable connector" }}
            </button>
          }
        </article>
      }
    }
  `,
})
export class AdminPlatformTabComponent {
  readonly platform = input<PlatformConfig | undefined>(undefined);
  readonly connectors = input<ConnectorConfig[]>([]);
  readonly providerSecrets = input<Record<string, ProviderSecretStatus>>({});
  readonly isPlatform = input<boolean>(false);

  readonly reload = output<void>();
  readonly secretUpdated = output<{ provider: string; status: ProviderSecretStatus }>();
  readonly notice = output<string | undefined>();
  readonly error = output<string | undefined>();

  protected readonly modelProvider = signal("");
  protected readonly leadModel = signal("");
  protected readonly specModel = signal("");
  protected readonly maxConc = signal(20);
  protected readonly platReason = signal("");
  protected readonly platBusy = signal(false);
  protected readonly openrouterKeyInput = signal("");
  protected readonly secretBusy = signal(false);
  private lastSyncedVersion = -1;

  protected readonly openrouterSecret = computed(() => this.providerSecrets()["openrouter"]);

  protected readonly activeProviderLabel = computed(() => {
    const pc = this.platform();
    if (!pc) return "Loading…";
    if (pc.model_provider === "openrouter") {
      return `OpenRouter · ${pc.lead_model?.trim() || "anthropic/claude-sonnet-4.5"}`;
    }
    if (pc.model_provider === "bedrock") {
      return `Amazon Bedrock · ${pc.lead_model?.trim() || "default"}`;
    }
    if (pc.model_provider === "scripted") {
      return "Scripted (local demo)";
    }
    return "Environment default";
  });

  protected readonly hasUnsavedPlatformChanges = computed(() => {
    const pc = this.platform();
    if (!pc) return false;
    return (
      this.modelProvider() !== (pc.model_provider ?? "") ||
      this.leadModel().trim() !== (pc.lead_model ?? "").trim() ||
      this.specModel().trim() !== (pc.specialist_model ?? "").trim() ||
      this.maxConc() !== pc.max_concurrent_tasks_per_room
    );
  });

  constructor() {
    effect(() => {
      const pc = this.platform();
      if (!pc) {
        this.lastSyncedVersion = -1;
        return;
      }
      if (pc.version === this.lastSyncedVersion) return;
      this.lastSyncedVersion = pc.version;
      untracked(() => {
        this.modelProvider.set(pc.model_provider ?? "");
        this.leadModel.set(pc.lead_model);
        this.specModel.set(pc.specialist_model);
        this.maxConc.set(pc.max_concurrent_tasks_per_room);
      });
    });
  }

  protected setMaxConc(raw: string) {
    const n = Math.round(Number(raw));
    this.maxConc.set(Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 20);
  }

  protected async toggleActionsFreeze(pc: PlatformConfig) {
    this.error.emit(undefined);
    try {
      await api.updatePlatformConfig({
        actions_frozen: !pc.actions_frozen,
        reason: pc.actions_frozen
          ? "Unfreeze outbound actions via Admin Console"
          : "Emergency freeze outbound actions via Admin Console",
      });
      this.notice.emit(
        pc.actions_frozen
          ? "Outbound actions unfrozen."
          : "Emergency kill-switch active: all outbound actions frozen.",
      );
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  private looksLikeBedrockModel(id: string): boolean {
    const v = id.trim();
    if (!v) return false;
    return /^(us|eu|ap|global|anthropic|amazon|meta|mistral|cohere)\.|^arn:aws(?:-[a-z0-9-]+)?:bedrock:/i.test(v);
  }

  protected onProviderChange(next: string) {
    const prevSaved = this.platform();
    this.modelProvider.set(next);
    // Clear inherited cross-provider Bedrock/OpenRouter IDs (including Bedrock ARNs) on provider switch,
    // while preserving explicitly user-typed invalid model IDs so server validation surfaces a clear error.
    if (next === "openrouter") {
      const lead = this.leadModel().trim();
      const spec = this.specModel().trim();
      if (
        lead &&
        (this.looksLikeBedrockModel(lead) ||
          (!lead.includes("/") &&
            prevSaved &&
            prevSaved.model_provider !== "openrouter" &&
            lead === (prevSaved.lead_model ?? "").trim()))
      ) {
        this.leadModel.set("");
      }
      if (
        spec &&
        (this.looksLikeBedrockModel(spec) ||
          (!spec.includes("/") &&
            prevSaved &&
            prevSaved.model_provider !== "openrouter" &&
            spec === (prevSaved.specialist_model ?? "").trim()))
      ) {
        this.specModel.set("");
      }
    } else if (next === "bedrock") {
      const lead = this.leadModel().trim();
      const spec = this.specModel().trim();
      if (lead.includes("/") && !lead.startsWith("arn:")) this.leadModel.set("");
      if (spec.includes("/") && !spec.startsWith("arn:")) this.specModel.set("");
    }
  }

  private resolvedPlatReason(fallback: string): string {
    const raw = this.platReason().trim();
    if (raw.length >= 3) return raw;
    return raw ? `Admin update: ${raw}` : fallback;
  }

  protected async savePlatformConfig() {
    this.platBusy.set(true);
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const updated = await api.updatePlatformConfig({
        model_provider: this.modelProvider(),
        lead_model: this.leadModel().trim(),
        specialist_model: this.specModel().trim(),
        max_concurrent_tasks_per_room: this.maxConc(),
        reason: this.resolvedPlatReason("Updated model routing via Admin Console"),
      });
      this.platReason.set("");
      const provLabel =
        updated.model_provider === "openrouter"
          ? `OpenRouter (${updated.lead_model || "anthropic/claude-sonnet-4.5"})`
          : updated.model_provider === "bedrock"
            ? `Amazon Bedrock (${updated.lead_model || "default"})`
            : updated.model_provider === "scripted"
              ? "Scripted (local demo)"
              : "Environment default";
      this.notice.emit(
        `Platform configuration applied: active runtime is now ${provLabel} (takes effect on next agent run).`,
      );
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    } finally {
      this.platBusy.set(false);
    }
  }

  protected async activateOpenRouter() {
    this.onProviderChange("openrouter");
    await this.savePlatformConfig();
  }

  protected async saveOpenRouterKey(e: Event) {
    e.preventDefault();
    const key = this.openrouterKeyInput().trim();
    if (key.length < 8) return;
    this.secretBusy.set(true);
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const updated = await api.setProviderSecret("openrouter", key);
      this.openrouterKeyInput.set("");
      this.secretUpdated.emit({ provider: "openrouter", status: updated });
      if (this.modelProvider() === "openrouter" && this.platform()?.model_provider !== "openrouter") {
        try {
          const pc = await api.updatePlatformConfig({
            model_provider: "openrouter",
            lead_model: this.leadModel().trim(),
            specialist_model: this.specModel().trim(),
            max_concurrent_tasks_per_room: this.maxConc(),
            reason: this.resolvedPlatReason("Enabled OpenRouter with stored API key"),
          });
          this.platReason.set("");
          this.notice.emit(
            `OpenRouter API key saved (${updated.hint}) and OpenRouter activated (${pc.lead_model || "anthropic/claude-sonnet-4.5"}).`,
          );
          this.reload.emit();
        } catch (err) {
          this.error.emit(
            `Key saved (${updated.hint}), but could not activate OpenRouter: ${(err as Error).message}`,
          );
        }
      } else if (this.platform()?.model_provider === "openrouter") {
        this.notice.emit(`OpenRouter API key saved (${updated.hint}). New agent runs will use this key.`);
      } else {
        this.notice.emit(
          `OpenRouter API key saved (${updated.hint}). Click "Activate OpenRouter" above to route agent runs through OpenRouter.`,
        );
      }
    } catch (err) {
      this.error.emit((err as Error).message);
    } finally {
      this.secretBusy.set(false);
    }
  }

  protected async clearOpenRouterKey() {
    this.secretBusy.set(true);
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      await api.deleteProviderSecret("openrouter");
      this.notice.emit("Stored OpenRouter API key cleared.");
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    } finally {
      this.secretBusy.set(false);
    }
  }

  protected async toggleConnector(c: ConnectorConfig) {
    this.error.emit(undefined);
    try {
      await api.saveConnector({ ...c, enabled: !c.enabled });
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }
}
