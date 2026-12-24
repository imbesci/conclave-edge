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
  getCachedAdmin,
  getCacheEpoch,
  setCachedAdmin,
  type ApprovalPolicy,
  type ChannelBinding,
  type ChannelDelivery,
  type ConnectorConfig,
  type Division,
  type PlatformConfig,
  type Playbook,
  type PlaybookRun,
  type ProviderSecretStatus,
  type RoleGrant,
  type ScheduleStatus,
  type Space,
} from "./api";
import { CitationDrawerComponent, type CitationTarget } from "./citation-drawer";
import { DiffDrawerComponent, type DiffRequest } from "./diff-drawer";
import { LineageModalComponent } from "./lineage-modal";
import { IconComponent, dateTime } from "./ui";

const STAGE_PRESETS: Record<
  string,
  {
    label: string;
    stages: { role: "requester" | "division_admin" | "compliance" }[];
  }
> = {
  requester: { label: "Requester only", stages: [{ role: "requester" }] },
  requester_div: {
    label: "Requester → Division Admin (2-stage)",
    stages: [{ role: "requester" }, { role: "division_admin" }],
  },
  requester_comp: {
    label: "Requester → Compliance (2-stage)",
    stages: [{ role: "requester" }, { role: "compliance" }],
  },
  compliance: { label: "Compliance only", stages: [{ role: "compliance" }] },
};

@Component({
  selector: "conclave-admin",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CitationDrawerComponent, DiffDrawerComponent, IconComponent, LineageModalComponent],
  host: { class: "main page-pad" },
  template: `
    <div style="max-width: 1020px; width: 100%; display: flex; flex-direction: column; gap: 18px">
      <header style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px">
        <div>
          <h1 style="margin: 0; font-size: 22px; font-weight: 600; display: flex; align-items: center; gap: 8px">
            <conclave-icon name="shield" color="var(--accent-ink)" />Configuration &amp; policies
          </h1>
          <div class="lbl" style="margin-top: 2px">
            Roles: {{ roleSummary() }} · every configuration change is versioned and WORM-audited
          </div>
        </div>
        <div class="tab-strip">
          <button class="btn small" type="button" [class.primary]="tab() === 'approvals'" (click)="tab.set('approvals')">
            Approval rules ({{ policies().length }})
          </button>
          <button class="btn small" type="button" [class.primary]="tab() === 'playbooks'" (click)="tab.set('playbooks')">
            Playbooks ({{ playbooks().length }})
          </button>
          <button class="btn small" type="button" [class.primary]="tab() === 'bridges'" (click)="tab.set('bridges')">
            Channel bridges ({{ bindings().length }})
          </button>
          @if (divisions().length) {
            <button class="btn small" type="button" [class.primary]="tab() === 'divisions'" (click)="tab.set('divisions')">
              Divisions ({{ divisions().length }})
            </button>
          }
          @if (isPlatform() || isCompliance()) {
            <button class="btn small" type="button" [class.primary]="tab() === 'platform'" (click)="tab.set('platform')">
              Platform &amp; kill-switches
            </button>
          }
        </div>
      </header>

      @if (notice()) {
        <div class="safe-note" style="margin: 0">{{ notice() }}</div>
      }
      @if (error()) {
        <div class="alert-box" role="alert">{{ error() }}</div>
      }

      @if (tab() === "approvals") {
        <div class="detail-grid" style="margin-top: 0">
          <section class="card" style="display: flex; flex-direction: column; gap: 12px">
            <h2 style="margin: 0; font-size: 16px; font-weight: 600">Add a required approval rule</h2>
            <p class="lbl" style="margin: 0">
              Takes effect on the very next tool call without editing Temporal workflows or redeploying pods.
            </p>
            <label class="field">
              Rule name
              <input [value]="polName()" (input)="polName.set($any($event.target).value)" placeholder="e.g. Dual-approve credit exports" />
            </label>
            <div class="form-grid-2">
              <label class="field">
                Tool pattern
                <input [value]="polTool()" (input)="polTool.set($any($event.target).value)" placeholder="sandbox.export or actions.*" />
              </label>
              <label class="field">
                Approval chain
                <select class="field-select" [value]="polPreset()" (change)="polPreset.set($any($event.target).value)">
                  <option value="requester" [selected]="polPreset() === 'requester'">Requester only</option>
                  <option value="requester_div" [selected]="polPreset() === 'requester_div'">Requester → Division Admin</option>
                  <option value="requester_comp" [selected]="polPreset() === 'requester_comp'">Requester → Compliance</option>
                  <option value="compliance" [selected]="polPreset() === 'compliance'">Compliance only</option>
                </select>
              </label>
            </div>
            <div class="form-grid-2">
              <label class="field">
                Owner tier
                <select class="field-select" [value]="polTier()" (change)="onPolTierChange($any($event.target).value)">
                  @if (myDivisions().length) { <option value="division" [selected]="polTier() === 'division'">Division</option> }
                  @if (isPlatform()) { <option value="platform" [selected]="polTier() === 'platform'">Platform</option> }
                  @if (isCompliance()) { <option value="compliance" [selected]="polTier() === 'compliance'">Compliance</option> }
                </select>
              </label>
              @if (polTier() === "division") {
                <label class="field">
                  Division
                  <select class="field-select" [value]="polDivision()" (change)="polDivision.set($any($event.target).value)">
                    @for (d of myDivisions(); track d.division_id) {
                      <option [value]="d.division_id" [selected]="polDivision() === d.division_id">{{ d.display_name }}</option>
                    }
                  </select>
                </label>
              } @else {
                <label class="field">
                  Space kind (optional)
                  <select class="field-select" [value]="polSpaceKind()" (change)="polSpaceKind.set($any($event.target).value)">
                    <option value="" [selected]="polSpaceKind() === ''">All spaces</option>
                    <option value="division" [selected]="polSpaceKind() === 'division'">Division spaces</option>
                    <option value="private" [selected]="polSpaceKind() === 'private'">Private rooms</option>
                    <option value="personal" [selected]="polSpaceKind() === 'personal'">Personal workspaces</option>
                  </select>
                </label>
              }
            </div>
            <label class="field">
              Only when task read groups (comma-separated, optional)
              <input [value]="polGroups()" (input)="polGroups.set($any($event.target).value)" placeholder="e.g. credit, wealth-clients" />
            </label>
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px">
              <input type="checkbox" [checked]="polUntrusted()" (change)="polUntrusted.set($any($event.target).checked)" />
              Trigger only when task read external/untrusted data (FIDES integrity check)
            </label>
            <button class="btn primary small" type="button" [disabled]="!polName().trim() || !polTool().trim()" (click)="createPolicy()">
              Save approval rule
            </button>
          </section>

          <section class="card" style="display: flex; flex-direction: column; gap: 12px">
            <h2 style="margin: 0; font-size: 16px; font-weight: 600">Policy simulator (dry-run)</h2>
            <p class="lbl" style="margin: 0">Test which approval policies and stages would fire before enabling or changing rules.</p>
            <label class="field">
              Space
              <select class="field-select" [value]="simSpace()" (change)="simSpace.set($any($event.target).value)">
                @for (s of simSpaces(); track s.space_id) {
                  <option [value]="s.space_id" [selected]="simSpace() === s.space_id">{{ s.name }} ({{ s.kind }})</option>
                }
              </select>
            </label>
            <label class="field">
              Tool call
              <input [value]="simTool()" (input)="simTool.set($any($event.target).value)" placeholder="sandbox.export" />
            </label>
            <label class="field">
              Sample args (JSON, optional — test arg_rules like to/subject/bytes)
              <input [value]="simArgsJson()" (input)="simArgsJson.set($any($event.target).value)" placeholder='{"path": "simulated.csv"}' />
            </label>
            <label style="display: flex; align-items: center; gap: 8px; font-size: 13px">
              <input type="checkbox" [checked]="simUntrusted()" (change)="simUntrusted.set($any($event.target).checked)" />
              Task has read untrusted store data
            </label>
            <button class="btn small" type="button" (click)="runSimulation()">Simulate policy evaluation</button>
            @if (simResult(); as res) {
              <div [class]="res.required ? 'card warn' : 'safe-note'" style="margin: 0; padding: 12px">
                @if (res.required) {
                  <b>Approval required ({{ res.stages.length }} stage{{ res.stages.length === 1 ? "" : "s" }})</b>
                  <div class="lbl" style="margin-top: 4px">
                    Stages: {{ stageChainText(res.stages) }}
                  </div>
                  <div class="lbl" style="margin-top: 4px">
                    Matched: {{ matchedNames(res.matched_policies) }}
                  </div>
                } @else {
                  No approval policy matched — tool runs immediately under its normal task token.
                }
              </div>
            }
          </section>
        </div>

        <h2 class="inbox-sh">Active &amp; paused approval policies</h2>
        @for (p of policies(); track p.policy_id) {
          <article class="card" style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px">
            <div>
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
                <b>{{ p.name }}</b>
                <span class="pill">{{ p.owner_tier }}{{ p.division_id ? " · " + p.division_id : "" }}</span>
                <span class="mono">{{ p.tool_pattern }}</span>
                <span class="pill" [class.done]="p.enabled">{{ p.enabled ? "enabled" : "paused" }}</span>
              </div>
              <div class="lbl" style="margin-top: 4px">
                Stages: {{ stageChainText(p.stages) }}
                @if (p.label_groups.length) { · groups: {{ p.label_groups.join(", ") }} }
                @if (p.require_when_untrusted_only) { · untrusted data only }
              </div>
            </div>
            @if (canManagePolicy(p)) {
              <button class="btn small" type="button" (click)="togglePolicy(p)">
                {{ p.enabled ? "Pause" : "Enable" }}
              </button>
            }
          </article>
        } @empty {
          <div class="card empty">No declarative approval policies configured yet.</div>
        }
      } @else if (tab() === "playbooks") {
        @if (canCreatePlaybook()) {
        <section class="card" style="display: flex; flex-direction: column; gap: 12px">
          <h2 style="margin: 0; font-size: 16px; font-weight: 600">Create desk playbook / scheduled brief</h2>
          <div class="form-grid-4">
            <label class="field">
              Slug
              <input [value]="pbSlug()" (input)="pbSlug.set($any($event.target).value)" placeholder="morning-brief" />
            </label>
            <label class="field">
              Display name
              <input [value]="pbName()" (input)="pbName.set($any($event.target).value)" placeholder="Morning Brief" />
            </label>
            <label class="field">
              Division scope
              <select class="field-select" [value]="pbDiv()" (change)="onPbDivChange($any($event.target).value)">
                @if (isPlatform()) { <option value="" [selected]="pbDiv() === ''">Firmwide</option> }
                @for (d of playbookDivisions(); track d.division_id) {
                  <option [value]="d.division_id" [selected]="pbDiv() === d.division_id">{{ d.display_name }}</option>
                }
              </select>
            </label>
            <label class="field">
              Target space
              <select class="field-select" [value]="pbSpace()" (change)="pbSpace.set($any($event.target).value)">
                <option value="" [selected]="pbSpace() === ''">Any space (manual only)</option>
                @for (s of pbSpaces(); track s.space_id) {
                  <option [value]="s.space_id" [selected]="pbSpace() === s.space_id">{{ s.name }}</option>
                }
              </select>
            </label>
          </div>
          <label class="field">
            Prompt template (use {{ '{' }}input{{ '}' }} for user parameters)
            <textarea rows="3" class="field-area" [value]="pbPrompt()" (input)="pbPrompt.set($any($event.target).value)"
              placeholder="Summarize exposure to {input} and cite every source."></textarea>
          </label>
          <div style="display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end">
            <label class="field" style="flex: 1; min-width: 160px">
              Cron schedule (optional)
              <input [value]="pbCron()" (input)="pbCron.set($any($event.target).value)" placeholder="0 7 * * 1-5" />
            </label>
            <label class="field" style="min-width: 150px">
              Timezone
              <select class="field-select" [value]="pbTimezone()" (change)="pbTimezone.set($any($event.target).value)">
                <option value="America/New_York" [selected]="pbTimezone() === 'America/New_York'">America/New_York</option>
                <option value="Europe/London" [selected]="pbTimezone() === 'Europe/London'">Europe/London</option>
                <option value="UTC" [selected]="pbTimezone() === 'UTC'">UTC</option>
                <option value="Asia/Tokyo" [selected]="pbTimezone() === 'Asia/Tokyo'">Asia/Tokyo</option>
              </select>
            </label>
            <label class="field" style="width: 130px">
              Diff alert (%)
              <input type="number" min="0" max="100" step="0.5" [value]="pbThreshold()" (input)="setThreshold($any($event.target).value)" />
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size: 13px; min-height: 40px">
              <input type="checkbox" [checked]="pbReview()" (change)="pbReview.set($any($event.target).checked)" />
              Mandatory Reviewer pass
            </label>
            <button class="btn primary small" type="button" [disabled]="!pbSlug().trim() || !pbName().trim() || !pbPrompt().trim()" (click)="savePlaybook()">
              Save playbook
            </button>
          </div>
        </section>
        }

        @for (pb of playbooks(); track pb.playbook_id) {
          @let sc = scheduleFor(pb);
          <article class="card" style="display: flex; flex-direction: column; gap: 10px">
            <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px">
              <div style="flex: 1; min-width: 0">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
                  <b>/{{ pb.slug }}</b> — {{ pb.name }}
                  <span class="lbl">v{{ pb.version }}</span>
                  @if (pb.schedule_cron) {
                    <span class="pill" [class.done]="pb.schedule_enabled">
                      {{ pb.schedule_cron }} ({{ pb.schedule_timezone || "America/New_York" }}) · {{ pb.schedule_enabled ? "Temporal scheduled" : "paused" }}
                    </span>
                  }
                  <span class="lbl">diff ≥ {{ pb.diff_threshold_pct ?? 5 }}%</span>
                </div>
                <div class="lbl" style="margin-top: 4px">{{ pb.description || pb.prompt_template }}</div>
                @if (sc) {
                  <div class="lbl" style="margin-top: 4px">
                    Temporal Schedule <span class="mono">{{ sc.schedule_id }}</span>
                    @if (sc.next_run_at && !sc.paused) { · next run {{ whenDate(sc.next_run_at, pb.schedule_timezone) }} }
                    · runs taken: {{ sc.num_actions }}
                  </div>
                }
              </div>
              <div style="display: flex; flex-wrap: wrap; gap: 8px">
                <button class="btn small" type="button" (click)="toggleRuns(pb)">
                  {{ openRunsFor() === pb.playbook_id ? "Hide diffs" : "Runs & diffs" }}
                </button>
                @if (pb.schedule_cron && canManagePlaybook(pb)) {
                  <button class="btn small" type="button" (click)="toggleSchedule(pb)">
                    {{ pb.schedule_enabled ? "Pause schedule" : "Enable schedule" }}
                  </button>
                  @if (pb.schedule_enabled) {
                    <button class="btn small" type="button" (click)="triggerSchedule(pb)">Trigger scheduled</button>
                  }
                }
                <button class="btn primary small" type="button" (click)="runPlaybookNow(pb)">Run now</button>
              </div>
            </div>
            @if (openRunsFor() === pb.playbook_id) {
              <div style="border-top: 1px solid var(--line); padding-top: 10px; display: flex; flex-direction: column; gap: 8px">
                @for (r of runsForSelected(); track r.run_id) {
                  <div class="person-row" style="align-items: flex-start; flex-direction: column; gap: 4px">
                    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; width: 100%">
                      <span class="pill" [class.done]="r.material_change">
                        {{ r.material_change ? "Material change" : "No material change" }}
                      </span>
                      <span class="pill">{{ r.trigger_kind }}</span>
                      <span class="lbl">{{ r.status }} · {{ whenDate(r.completed_at || r.started_at) }}</span>
                      <span class="mono" style="font-size: 12px">{{ r.triggered_by }}</span>
                      @if (r.previous_run_id) {
                        <button class="btn small" type="button" style="margin-left: auto"
                          (click)="comparingRun.set({ kind: 'playbook_runs', playbookId: pb.playbook_id, leftRunId: r.previous_run_id!, rightRunId: r.run_id })">
                          <conclave-icon name="compare" [size]="12" />Compare with prior
                        </button>
                      }
                    </div>
                    @if (r.diff_summary?.reasons?.length) {
                      <div class="lbl">{{ r.diff_summary.reasons!.join(" · ") }}</div>
                    }
                  </div>
                } @empty {
                  <div class="lbl">No recorded runs yet.</div>
                }
              </div>
            }
          </article>
        } @empty {
          <div class="card empty">No playbooks configured yet.</div>
        }
      } @else if (tab() === "bridges") {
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
      } @else if (tab() === "divisions") {
        @for (d of divisions(); track d.division_id) {
          <article class="card" style="display: flex; flex-direction: column; gap: 10px">
            <div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px">
              <div>
                <b>{{ d.display_name }}</b> <span class="mono">({{ d.division_id }})</span>
                <div class="lbl">Owned groups: {{ d.group_ids.join(", ") || "none" }} · concurrency cap: {{ d.max_concurrent_tasks_per_room }}/room</div>
              </div>
              <div style="display: flex; gap: 8px; align-items: center">
                <span class="pill">{{ d.label_mode }}</span>
                @if (canToggleDivisionMode(d)) {
                  <button class="btn small" type="button" (click)="toggleDivisionMode(d)">
                    Switch to {{ d.label_mode === "per_person" ? "strict" : "per_person" }}
                  </button>
                }
              </div>
            </div>
            <div class="lbl">Enabled tool ceiling: <span class="mono">{{ d.enabled_tools.join(", ") || "inherit platform" }}</span></div>
          </article>
        }

        @if (canCreateDivSpace()) {
        <section class="card" style="display: flex; flex-direction: column; gap: 12px">
          <h2 style="margin: 0; font-size: 16px; font-weight: 600">Create division space</h2>
          <div class="form-grid-3">
            <label class="field">
              Division
              <select class="field-select" [value]="newSpDiv()" (change)="newSpDiv.set($any($event.target).value)">
                @for (d of spaceCreatableDivisions(); track d.division_id) {
                  <option [value]="d.division_id" [selected]="newSpDiv() === d.division_id">{{ d.display_name }}</option>
                }
              </select>
            </label>
            <label class="field">
              Space name
              <input [value]="newSpName()" (input)="newSpName.set($any($event.target).value)" placeholder="e.g. sector-banks" />
            </label>
            <label class="field">
              Required groups (comma-separated)
              <input [value]="newSpGroups()" (input)="newSpGroups.set($any($event.target).value)" placeholder="credit" />
            </label>
          </div>
          <button class="btn primary small" style="align-self: flex-start" type="button"
            [disabled]="!newSpName().trim() || !newSpGroups().trim()" (click)="createDivSpace()">
            Create division space
          </button>
        </section>
        }

        @if (divisionSpaces().length) {
          <section class="card" style="display: flex; flex-direction: column; gap: 12px">
            <h2 style="margin: 0; font-size: 16px; font-weight: 600">Edit division space admission (dry-run preview)</h2>
            <p class="lbl" style="margin: 0">
              Preview counts of affected members, running tasks, and permitted labels before rotating a division space's epoch.
            </p>
            <div class="form-grid-3">
              <label class="field">
                Division space
                <select class="field-select" [value]="editSpId()" (change)="editSpId.set($any($event.target).value); admPreview.set(undefined)">
                  @for (s of divisionSpaces(); track s.space_id) {
                    <option [value]="s.space_id" [selected]="editSpId() === s.space_id">{{ s.name }} ({{ s.space_id }})</option>
                  }
                </select>
              </label>
              <label class="field">
                Required groups (comma-separated)
                <input [value]="editSpGroups()" (input)="editSpGroups.set($any($event.target).value)" placeholder="credit, research" />
              </label>
              <label class="field">
                Label mode override
                <select class="field-select" [value]="editSpMode()" (change)="editSpMode.set($any($event.target).value)">
                  <option value="" [selected]="editSpMode() === ''">Inherit division</option>
                  <option value="strict" [selected]="editSpMode() === 'strict'">strict</option>
                  @if (isCompliance()) { <option value="per_person" [selected]="editSpMode() === 'per_person'">per_person</option> }
                </select>
              </label>
            </div>
            <div style="display: flex; gap: 8px">
              <button class="btn small" type="button" [disabled]="!editSpId() || !editSpGroups().trim()" (click)="previewSpaceAdmission()">
                Preview impact
              </button>
              <button class="btn primary small" type="button" [disabled]="!editSpId() || !editSpGroups().trim()" (click)="applySpaceAdmission()">
                Apply admission policy
              </button>
            </div>
            @if (admPreview(); as pv) {
              <div class="safe-note" style="margin: 0">
                Current members: <b>{{ pv.current_members }}</b> · would remove: <b>{{ pv.would_remove_count }}</b>
                · running tasks to cancel: <b>{{ pv.running_tasks_to_cancel }}</b>
                · permitted labels: <b>{{ pv.permitted_labels_before }} → {{ pv.permitted_labels_after }}</b>
              </div>
            }
          </section>
        }
      } @else if (tab() === "platform") {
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
      }
    </div>
    @if (comparingRun(); as req) {
      <conclave-diff-drawer [request]="req" (closed)="comparingRun.set(undefined)"
        (inspectCitation)="comparingRun.set(undefined); inspectingCitation.set($event)" />
    }
    @if (inspectingCitation(); as cite) {
      <div class="overlay" (click)="inspectingCitation.set(undefined)">
        <div class="citation-modal-shell" (click)="$event.stopPropagation()">
          <conclave-citation-drawer [target]="cite" (closed)="inspectingCitation.set(undefined)"
            (openLineage)="inspectingCitation.set(undefined); lineageMsgId.set($event)" />
        </div>
      </div>
    }
    @if (lineageMsgId(); as mid) {
      <conclave-lineage-modal [messageId]="mid" (closed)="lineageMsgId.set(undefined)" />
    }
  `,
})
export class AdminViewComponent {
  readonly roles = input<RoleGrant[]>([]);
  readonly spaces = input<Space[]>([]);
  readonly openSpace = output<string>();
  readonly spacesChanged = output<void>();

  protected readonly isPlatform = computed(() =>
    this.roles().some((r) => r.role === "platform_admin"),
  );
  protected readonly isCompliance = computed(() =>
    this.roles().some((r) => r.role === "compliance_admin"),
  );
  protected readonly myDivisions = computed(() => {
    const scopes = new Set(
      this.roles()
        .filter((r) => r.role === "division_admin")
        .map((r) => r.scope_id),
    );
    return this.divisions().filter(
      (d) => scopes.has("*") || scopes.has(d.division_id),
    );
  });
  protected readonly playbookDivisions = computed(() =>
    this.isPlatform() ? this.divisions() : this.myDivisions(),
  );
  protected readonly canCreatePlaybook = computed(
    () => this.isPlatform() || this.myDivisions().length > 0,
  );
  protected readonly canCreateDivSpace = computed(
    () => this.isCompliance() || this.myDivisions().length > 0,
  );
  protected readonly spaceCreatableDivisions = computed(() =>
    this.isCompliance() ? this.divisions() : this.myDivisions(),
  );
  protected readonly divisionSpaces = computed(() => {
    const byId = new Map<string, Space>();
    for (const s of this.spaces()) {
      if (s.kind === "division") byId.set(s.space_id, s);
    }
    for (const s of this.adminDivSpaces()) {
      if (!byId.has(s.space_id)) byId.set(s.space_id, s);
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  });
  protected readonly bridgeableSpaces = computed(() => {
    const byId = new Map<string, Space>();
    for (const s of this.spaces()) {
      if (s.kind !== "personal") byId.set(s.space_id, s);
    }
    for (const s of this.adminDivSpaces()) {
      if (!byId.has(s.space_id)) byId.set(s.space_id, s);
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  });
  protected readonly simSpaces = computed(() =>
    this.isCompliance() ? this.spaces() : this.divisionSpaces(),
  );
  protected readonly pbSpaces = computed(() => {
    const div = this.pbDiv();
    const all = this.divisionSpaces();
    if (!div) return all.filter((s) => !s.division_id);
    return all.filter((s) => !s.division_id || s.division_id === div);
  });
  protected readonly roleSummary = computed(() =>
    this.roles()
      .map((r) => (r.scope_id === "*" ? r.role : `${r.role}:${r.scope_id}`))
      .join(", "),
  );

  private readonly initialAdmin = getCachedAdmin();
  protected readonly tab = signal<
    "approvals" | "playbooks" | "bridges" | "divisions" | "platform"
  >("approvals");
  protected readonly policies = signal<ApprovalPolicy[]>(this.initialAdmin?.policies ?? []);
  protected readonly playbooks = signal<Playbook[]>(this.initialAdmin?.playbooks ?? []);
  protected readonly schedules = signal<ScheduleStatus[]>(this.initialAdmin?.schedules ?? []);
  protected readonly openRunsFor = signal<string | undefined>(undefined);
  protected readonly runsForSelected = signal<PlaybookRun[]>([]);
  protected readonly comparingRun = signal<DiffRequest | undefined>(undefined);
  protected readonly inspectingCitation = signal<CitationTarget | undefined>(undefined);
  protected readonly lineageMsgId = signal<string | undefined>(undefined);
  protected readonly bindings = signal<ChannelBinding[]>(this.initialAdmin?.bindings ?? []);
  protected readonly adminDivSpaces = signal<Space[]>(this.initialAdmin?.adminDivSpaces ?? []);
  protected readonly openDeliveriesFor = signal<string | undefined>(undefined);
  protected readonly deliveriesForSelected = signal<ChannelDelivery[]>([]);
  protected readonly newBridgeSecret = signal<
    { provider: string; secret: string } | undefined
  >(undefined);
  protected readonly divisions = signal<Division[]>(this.initialAdmin?.divisions ?? []);
  protected readonly platform = signal<PlatformConfig | undefined>(this.initialAdmin?.platform);
  protected readonly connectors = signal<ConnectorConfig[]>(this.initialAdmin?.connectors ?? []);
  protected readonly providerSecrets = signal<Record<string, ProviderSecretStatus>>(
    this.initialAdmin?.secrets ?? {},
  );
  protected readonly openrouterSecret = computed(() => this.providerSecrets()["openrouter"]);
  protected readonly notice = signal<string | undefined>(undefined);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly whenDate = dateTime;

  // Approval policy builder state
  protected readonly polName = signal("");
  protected readonly polTool = signal("sandbox.export");
  protected readonly polPreset = signal("requester_comp");
  protected readonly polTier = signal("division");
  protected readonly polDivision = signal("");
  protected readonly polSpaceKind = signal("");
  protected readonly polGroups = signal("");
  protected readonly polUntrusted = signal(false);

  // Simulator state
  protected readonly simSpace = signal("");
  protected readonly simTool = signal("sandbox.export");
  protected readonly simUntrusted = signal(true);
  protected readonly simArgsJson = signal('{"path": "simulated.csv"}');
  protected readonly simResult = signal<
    | {
        required: boolean;
        matched_policies: {
          policy_id: string;
          name: string;
          owner_tier: string;
        }[];
        stages: { role: string }[];
      }
    | undefined
  >(undefined);

  // Playbook builder state
  protected readonly pbSlug = signal("");
  protected readonly pbName = signal("");
  protected readonly pbDiv = signal("");
  protected readonly pbSpace = signal("");
  protected readonly pbPrompt = signal("");
  protected readonly pbCron = signal("");
  protected readonly pbTimezone = signal("America/New_York");
  protected readonly pbThreshold = signal(5);
  protected readonly pbReview = signal(true);

  // Division space builder & admission preview state
  protected readonly newSpDiv = signal("");
  protected readonly newSpName = signal("");
  protected readonly newSpGroups = signal("");
  protected readonly editSpId = signal("");
  protected readonly editSpGroups = signal("");
  protected readonly editSpMode = signal("");
  protected readonly admPreview = signal<
    | {
        current_members: number;
        would_remove_count: number;
        running_tasks_to_cancel: number;
        permitted_labels_before: number;
        permitted_labels_after: number;
      }
    | undefined
  >(undefined);

  // Platform config & OpenRouter secret form state
  protected readonly modelProvider = signal<string>(this.initialAdmin?.platform?.model_provider ?? "");
  protected readonly leadModel = signal(this.initialAdmin?.platform?.lead_model ?? "");
  protected readonly specModel = signal(this.initialAdmin?.platform?.specialist_model ?? "");
  protected readonly maxConc = signal(this.initialAdmin?.platform?.max_concurrent_tasks_per_room ?? 20);
  protected readonly platReason = signal("");
  protected readonly platBusy = signal(false);
  protected readonly openrouterKeyInput = signal("");
  protected readonly secretBusy = signal(false);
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

  // Channel bridge builder state
  protected readonly brSpace = signal("");
  protected readonly brProvider = signal<"teams" | "slack">("teams");
  protected readonly brChannelId = signal("");
  protected readonly brChannelName = signal("");
  protected readonly brWebhookUrl = signal("");
  protected readonly brUsersText = signal("");
  protected readonly brPostAnswers = signal(true);
  protected readonly brPostApprovals = signal(true);

  constructor() {
    effect(() => {
      // Re-load when the signed-in user's role grants change without reading/writing state signals synchronously.
      this.roles();
      untracked(() => {
        if (this.tab() === "platform" && !(this.isPlatform() || this.isCompliance())) {
          this.tab.set("approvals");
        }
        void this.loadAll();
      });
    });
    effect(() => {
      const simList = this.simSpaces();
      const divList = this.divisionSpaces();
      const pbList = this.pbSpaces();
      const brList = this.bridgeableSpaces();
      untracked(() => {
        if (simList.length && !simList.some((s) => s.space_id === this.simSpace())) {
          this.simSpace.set(simList[0]!.space_id);
        }
        if (pbList.length && !pbList.some((s) => s.space_id === this.pbSpace())) {
          this.pbSpace.set(pbList[0]!.space_id);
        }
        if (divList.length && !this.editSpId()) {
          this.editSpId.set(divList[0]!.space_id);
        }
        if (brList.length && !brList.some((s) => s.space_id === this.brSpace())) {
          this.brSpace.set(brList[0]!.space_id);
        }
      });
    });
  }

  protected canManagePolicy(p: ApprovalPolicy): boolean {
    if (p.owner_tier === "compliance") return this.isCompliance();
    if (p.owner_tier === "platform") return this.isPlatform();
    return (
      this.isCompliance() ||
      this.myDivisions().some((d) => d.division_id === p.division_id)
    );
  }

  protected canManagePlaybook(pb: Playbook): boolean {
    if (this.isPlatform()) return true;
    return Boolean(
      pb.division_id &&
        this.myDivisions().some((d) => d.division_id === pb.division_id),
    );
  }

  protected canToggleDivisionMode(d: Division): boolean {
    if (d.label_mode === "strict") return this.isCompliance();
    return (
      this.isCompliance() ||
      this.isPlatform() ||
      this.myDivisions().some((x) => x.division_id === d.division_id)
    );
  }

  protected onPolTierChange(tier: string) {
    this.polTier.set(tier);
    if (tier === "division") {
      this.polSpaceKind.set("");
    }
  }

  protected onPbDivChange(div: string) {
    this.pbDiv.set(div);
    const matching = this.pbSpaces();
    this.pbSpace.set(matching[0]?.space_id ?? "");
  }

  protected setThreshold(raw: string) {
    const n = Number(raw);
    this.pbThreshold.set(
      Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 5,
    );
  }

  protected setMaxConc(raw: string) {
    const n = Math.round(Number(raw));
    this.maxConc.set(Number.isFinite(n) ? Math.min(50, Math.max(1, n)) : 20);
  }

  protected async loadAll() {
    const ep = getCacheEpoch();
    this.error.set(undefined);
    try {
      const canPlat = this.isPlatform() || this.isCompliance();
      const [pols, pbs, scheds, divs, pc, conns, brs, admDivs, secs] = await Promise.all([
        api.approvalPolicies().catch(() => []),
        api.playbooks().catch(() => []),
        api.schedules().catch(() => []),
        api.divisions().catch(() => []),
        canPlat ? api.platformConfig().catch(() => undefined) : Promise.resolve(undefined),
        canPlat ? api.connectors().catch(() => []) : Promise.resolve([]),
        api.channelBindings().catch(() => []),
        api.adminDivisionSpaces().catch(() => []),
        this.isPlatform() ? api.providerSecrets().catch(() => undefined) : Promise.resolve(undefined),
      ]);
      if (ep !== getCacheEpoch()) return;
      this.policies.set(pols);
      this.playbooks.set(pbs);
      this.schedules.set(scheds);
      this.divisions.set(divs);
      this.platform.set(pc);
      this.connectors.set(conns);
      this.bindings.set(brs);
      this.adminDivSpaces.set(admDivs);
      if (secs) this.providerSecrets.set(secs);
      setCachedAdmin(
        {
          policies: pols,
          playbooks: pbs,
          schedules: scheds,
          divisions: divs,
          platform: pc,
          connectors: conns,
          bindings: brs,
          adminDivSpaces: admDivs,
          secrets: secs,
        },
        ep,
      );

      const mine = this.myDivisions();
      if (mine.length) {
        if (!this.polDivision()) this.polDivision.set(mine[0]!.division_id);
        if (!this.pbDiv()) this.pbDiv.set(mine[0]!.division_id);
      }
      const creatable = this.spaceCreatableDivisions();
      if (creatable.length && !creatable.some((d) => d.division_id === this.newSpDiv())) {
        this.newSpDiv.set(creatable[0]!.division_id);
      }
      // Choose an owner tier the current user is actually authorized to save!
      if (!mine.length && this.polTier() === "division") {
        this.polTier.set(this.isCompliance() ? "compliance" : "platform");
      }
      if (pc) {
        this.modelProvider.set(pc.model_provider ?? "");
        this.leadModel.set(pc.lead_model);
        this.specModel.set(pc.specialist_model);
        this.maxConc.set(pc.max_concurrent_tasks_per_room);
      }
      const openId = this.openRunsFor();
      if (openId) {
        if (pbs.some((p) => p.playbook_id === openId)) {
          const runs = await api.playbookRuns(openId).catch(() => []);
          if (this.openRunsFor() === openId) {
            this.runsForSelected.set(runs);
          }
        } else {
          this.openRunsFor.set(undefined);
          this.runsForSelected.set([]);
        }
      }
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected stageChainText(stages: { role: string }[]) {
    return stages.map((s) => s.role).join(" → ");
  }

  protected matchedNames(list: { name: string }[]) {
    return list.map((x) => x.name).join(", ");
  }

  protected async createPolicy() {
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      const preset =
        STAGE_PRESETS[this.polPreset()] ?? STAGE_PRESETS["requester"]!;
      const tier = this.polTier();
      const divId = tier === "division" ? this.polDivision() : undefined;
      const groups = this.polGroups()
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await api.saveApprovalPolicy({
        name: this.polName().trim(),
        owner_tier: tier,
        division_id: divId,
        space_kind: tier === "division" ? null : this.polSpaceKind() || null,
        tool_pattern: this.polTool().trim(),
        require_when_untrusted_only: this.polUntrusted(),
        label_groups: groups,
        stages: preset.stages.map((s) =>
          s.role === "division_admin" && divId
            ? { ...s, division_id: divId }
            : s,
        ),
        enabled: true,
      });
      this.polName.set("");
      this.notice.set(
        "Approval rule saved and active immediately (WORM-audited).",
      );
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async togglePolicy(p: ApprovalPolicy) {
    this.error.set(undefined);
    try {
      await api.toggleApprovalPolicy(p.policy_id, !p.enabled);
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async runSimulation() {
    this.error.set(undefined);
    try {
      let parsedArgs: Record<string, any> = {};
      const rawArgs = this.simArgsJson().trim();
      if (rawArgs) {
        const parsed = JSON.parse(rawArgs);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          parsedArgs = parsed;
        }
      }
      this.simResult.set(
        await api.simulateApproval({
          space_id: this.simSpace(),
          tool: this.simTool().trim(),
          untrusted_data_read: this.simUntrusted(),
          args: parsedArgs,
        }),
      );
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async savePlaybook() {
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      const steps = [
        { kind: "agent", role: "lead" },
        ...(this.pbReview() ? [{ kind: "review_gate", role: "reviewer" }] : []),
      ];
      const cron = this.pbCron().trim();
      await api.createPlaybook({
        division_id: this.pbDiv() || null,
        space_id: this.pbSpace() || null,
        slug: this.pbSlug().trim().toLowerCase(),
        name: this.pbName().trim(),
        prompt_template: this.pbPrompt().trim(),
        steps,
        schedule_cron: cron || null,
        schedule_timezone: this.pbTimezone(),
        schedule_enabled: Boolean(cron),
        diff_threshold_pct: Math.min(100, Math.max(0, this.pbThreshold())),
      });
      this.pbSlug.set("");
      this.pbName.set("");
      this.pbPrompt.set("");
      this.pbCron.set("");
      this.notice.set(
        cron
          ? "Playbook saved and synced to Temporal Schedule."
          : "Playbook saved.",
      );
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected scheduleFor(pb: Playbook): ScheduleStatus | undefined {
    const sid = pb.division_id
      ? `conclave-playbook:div:${pb.division_id}:${pb.slug}`
      : `conclave-playbook:global:${pb.slug}`;
    return this.schedules().find((s) => s.schedule_id === sid);
  }

  protected async triggerSchedule(pb: Playbook) {
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      const r = await api.triggerPlaybookSchedule(pb.playbook_id);
      this.notice.set(
        `Triggered Temporal Schedule ${r.schedule_id} (runs read-only under desk scheduler identity).`,
      );
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async toggleRuns(pb: Playbook) {
    if (this.openRunsFor() === pb.playbook_id) {
      this.openRunsFor.set(undefined);
      this.runsForSelected.set([]);
      return;
    }
    this.error.set(undefined);
    this.runsForSelected.set([]);
    this.openRunsFor.set(pb.playbook_id);
    try {
      const runs = await api.playbookRuns(pb.playbook_id);
      if (this.openRunsFor() === pb.playbook_id) {
        this.runsForSelected.set(runs);
      }
    } catch (err) {
      if (this.openRunsFor() === pb.playbook_id) {
        this.error.set((err as Error).message);
      }
    }
  }

  protected async toggleSchedule(pb: Playbook) {
    this.error.set(undefined);
    try {
      await api.togglePlaybookSchedule(pb.playbook_id, !pb.schedule_enabled);
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async runPlaybookNow(pb: Playbook) {
    this.error.set(undefined);
    try {
      const target = pb.space_id || this.spaces()[0]?.space_id;
      await api.runPlaybook(pb.playbook_id, target);
      if (target) this.openSpace.emit(target);
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async toggleDivisionMode(d: Division) {
    this.error.set(undefined);
    try {
      await api.patchDivision(d.division_id, {
        label_mode: d.label_mode === "per_person" ? "strict" : "per_person",
      });
      this.notice.set(
        `Updated ${d.display_name} label mode and rotated inheriting spaces.`,
      );
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async createDivSpace() {
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      const groups = this.newSpGroups()
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
      const r = await api.createDivisionSpace(this.newSpDiv(), {
        name: this.newSpName().trim(),
        admission: [groups],
      });
      this.newSpName.set("");
      this.newSpGroups.set("");
      this.notice.set(`Created division space ${r.space_id}.`);
      this.spacesChanged.emit();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async previewSpaceAdmission() {
    this.error.set(undefined);
    try {
      const groups = this.editSpGroups()
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
      const body: Record<string, any> = { admission: [groups] };
      if (this.editSpMode()) body["label_mode"] = this.editSpMode();
      this.admPreview.set(await api.previewAdmission(this.editSpId(), body));
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async applySpaceAdmission() {
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      const groups = this.editSpGroups()
        .split(",")
        .map((g) => g.trim())
        .filter(Boolean);
      const body: Record<string, any> = { admission: [groups] };
      if (this.editSpMode()) body["label_mode"] = this.editSpMode();
      const res = await api.updateAdmission(this.editSpId(), body);
      this.admPreview.set(undefined);
      this.notice.set(
        `Updated admission policy for ${res.space_id} (epoch ${res.epoch}, removed ${res.removed_count}).`,
      );
      this.spacesChanged.emit();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async toggleActionsFreeze(pc: PlatformConfig) {
    this.error.set(undefined);
    try {
      await api.updatePlatformConfig({
        actions_frozen: !pc.actions_frozen,
        reason: pc.actions_frozen
          ? "Unfreeze outbound actions via Admin Console"
          : "Emergency freeze outbound actions via Admin Console",
      });
      this.notice.set(
        pc.actions_frozen
          ? "Outbound actions unfrozen."
          : "Emergency kill-switch active: all outbound actions frozen.",
      );
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  private looksLikeBedrockModel(id: string): boolean {
    const v = id.trim();
    if (!v) return false;
    return /^(us|eu|ap|global|anthropic|amazon|meta|mistral|cohere)\.|^arn:aws:bedrock:/i.test(v);
  }

  protected onProviderChange(next: string) {
    const prevSaved = this.platform();
    this.modelProvider.set(next);
    // Clear inherited cross-provider Bedrock/OpenRouter IDs on provider switch, while preserving
    // explicitly user-typed invalid model IDs so server validation surfaces a clear error.
    if (next === "openrouter") {
      const lead = this.leadModel().trim();
      const spec = this.specModel().trim();
      if (
        lead &&
        !lead.includes("/") &&
        (this.looksLikeBedrockModel(lead) ||
          (prevSaved && prevSaved.model_provider !== "openrouter" && lead === (prevSaved.lead_model ?? "").trim()))
      ) {
        this.leadModel.set("");
      }
      if (
        spec &&
        !spec.includes("/") &&
        (this.looksLikeBedrockModel(spec) ||
          (prevSaved && prevSaved.model_provider !== "openrouter" && spec === (prevSaved.specialist_model ?? "").trim()))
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
    this.error.set(undefined);
    this.notice.set(undefined);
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
      this.notice.set(`Platform configuration applied: active runtime is now ${provLabel} (takes effect on next agent run).`);
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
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
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      const updated = await api.setProviderSecret("openrouter", key);
      this.openrouterKeyInput.set("");
      this.providerSecrets.update((m) => ({ ...m, openrouter: updated }));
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
          this.notice.set(
            `OpenRouter API key saved (${updated.hint}) and OpenRouter activated (${pc.lead_model || "anthropic/claude-sonnet-4.5"}).`,
          );
          await this.loadAll();
        } catch (err) {
          this.error.set(`Key saved (${updated.hint}), but could not activate OpenRouter: ${(err as Error).message}`);
        }
      } else if (this.platform()?.model_provider === "openrouter") {
        this.notice.set(`OpenRouter API key saved (${updated.hint}). New agent runs will use this key.`);
      } else {
        this.notice.set(`OpenRouter API key saved (${updated.hint}). Click "Activate OpenRouter" above to route agent runs through OpenRouter.`);
      }
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.secretBusy.set(false);
    }
  }

  protected async clearOpenRouterKey() {
    this.secretBusy.set(true);
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      await api.deleteProviderSecret("openrouter");
      this.notice.set("Stored OpenRouter API key cleared.");
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    } finally {
      this.secretBusy.set(false);
    }
  }

  protected async toggleConnector(c: ConnectorConfig) {
    this.error.set(undefined);
    try {
      await api.saveConnector({ ...c, enabled: !c.enabled });
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected mappedUserCount(b: ChannelBinding): number {
    return b.mapped_user_count ?? Object.keys(b.allowed_external_users ?? {}).length;
  }

  protected async rotateBridgeSecret(b: ChannelBinding) {
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      const res = await api.rotateChannelSecret(b.binding_id);
      this.newBridgeSecret.set({
        provider: b.provider,
        secret: res.signing_secret,
      });
      this.notice.set("Bridge HMAC signing secret rotated (WORM-audited without secret plaintext).");
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async confirmMyLink(b: ChannelBinding, externalUserId: string) {
    this.error.set(undefined);
    this.notice.set(undefined);
    try {
      await api.confirmChannelLink(b.binding_id, externalUserId);
      this.notice.set(`Confirmed your ${b.provider} link (${externalUserId}).`);
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected formatJson(obj: Record<string, any>): string {
    return JSON.stringify(obj ?? {}, null, 2);
  }

  protected async createBridge() {
    this.error.set(undefined);
    this.notice.set(undefined);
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
        external_channel_name:
          this.brChannelName().trim() || this.brChannelId().trim(),
        webhook_url: this.brWebhookUrl().trim(),
        allowed_external_users: allowed,
        post_agent_answers: this.brPostAnswers(),
        post_approvals: this.brPostApprovals(),
      });
      if (created.signing_secret) {
        this.newBridgeSecret.set({
          provider: created.provider,
          secret: created.signing_secret,
        });
      }
      this.brChannelId.set("");
      this.brChannelName.set("");
      this.brWebhookUrl.set("");
      this.brUsersText.set("");
      this.notice.set("Channel bridge created and WORM-audited.");
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async toggleBridge(b: ChannelBinding) {
    this.error.set(undefined);
    try {
      await api.patchChannelBinding(b.binding_id, { enabled: !b.enabled });
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async removeBridge(b: ChannelBinding) {
    this.error.set(undefined);
    try {
      await api.deleteChannelBinding(b.binding_id);
      if (this.openDeliveriesFor() === b.binding_id) {
        this.openDeliveriesFor.set(undefined);
        this.deliveriesForSelected.set([]);
      }
      this.notice.set("Channel bridge deleted.");
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async toggleDeliveries(b: ChannelBinding) {
    if (this.openDeliveriesFor() === b.binding_id) {
      this.openDeliveriesFor.set(undefined);
      this.deliveriesForSelected.set([]);
      return;
    }
    this.error.set(undefined);
    this.deliveriesForSelected.set([]);
    this.openDeliveriesFor.set(b.binding_id);
    try {
      const list = await api.channelDeliveries(b.binding_id);
      if (this.openDeliveriesFor() === b.binding_id) {
        this.deliveriesForSelected.set(list);
      }
    } catch (err) {
      if (this.openDeliveriesFor() === b.binding_id) {
        this.error.set((err as Error).message);
      }
    }
  }
}
