import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  output,
  signal,
  untracked,
} from "@angular/core";

import { api, type ApprovalPolicy, type Division, type Space } from "../api";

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
  selector: "conclave-admin-approvals-tab",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: "display: contents" },
  template: `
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
  `,
})
export class AdminApprovalsTabComponent {
  readonly policies = input<ApprovalPolicy[]>([]);
  readonly myDivisions = input<Division[]>([]);
  readonly simSpaces = input<Space[]>([]);
  readonly isPlatform = input<boolean>(false);
  readonly isCompliance = input<boolean>(false);

  readonly reload = output<void>();
  readonly notice = output<string | undefined>();
  readonly error = output<string | undefined>();

  protected readonly polName = signal("");
  protected readonly polTool = signal("sandbox.export");
  protected readonly polPreset = signal("requester_comp");
  protected readonly polTier = signal("division");
  protected readonly polDivision = signal("");
  protected readonly polSpaceKind = signal("");
  protected readonly polGroups = signal("");
  protected readonly polUntrusted = signal(false);

  protected readonly simSpace = signal("");
  protected readonly simTool = signal("sandbox.export");
  protected readonly simUntrusted = signal(true);
  protected readonly simArgsJson = signal('{"path": "simulated.csv"}');
  protected readonly simResult = signal<
    | {
        required: boolean;
        matched_policies: { policy_id: string; name: string; owner_tier: string }[];
        stages: { role: string }[];
      }
    | undefined
  >(undefined);

  constructor() {
    effect(() => {
      const simList = this.simSpaces();
      const mine = this.myDivisions();
      const isPlat = this.isPlatform();
      const isComp = this.isCompliance();
      untracked(() => {
        if (simList.length && !simList.some((s) => s.space_id === this.simSpace())) {
          this.simSpace.set(simList[0]!.space_id);
        }
        if (mine.length && !mine.some((d) => d.division_id === this.polDivision())) {
          this.polDivision.set(mine[0]!.division_id);
        }
        // MEDIUM-1: Only change polTier when the user has a non-empty list of allowed tiers
        // and the current tier isn't permitted — never flip division -> platform while divisions are still loading!
        const allowedTiers: string[] = [];
        if (mine.length) allowedTiers.push("division");
        if (isPlat) allowedTiers.push("platform");
        if (isComp) allowedTiers.push("compliance");
        if (allowedTiers.length && !allowedTiers.includes(this.polTier())) {
          this.polTier.set(allowedTiers[0]!);
        }
      });
    });
  }

  protected canManagePolicy(p: ApprovalPolicy): boolean {
    if (p.owner_tier === "compliance") return this.isCompliance();
    if (p.owner_tier === "platform") return this.isPlatform();
    return this.isCompliance() || this.myDivisions().some((d) => d.division_id === p.division_id);
  }

  protected onPolTierChange(tier: string) {
    this.polTier.set(tier);
    if (tier === "division") this.polSpaceKind.set("");
  }

  protected stageChainText(stages: { role: string }[]) {
    return stages.map((s) => s.role).join(" → ");
  }

  protected matchedNames(list: { name: string }[]) {
    return list.map((x) => x.name).join(", ");
  }

  protected async createPolicy() {
    this.error.emit(undefined);
    this.notice.emit(undefined);
    try {
      const preset = STAGE_PRESETS[this.polPreset()] ?? STAGE_PRESETS["requester"]!;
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
          s.role === "division_admin" && divId ? { ...s, division_id: divId } : s,
        ),
        enabled: true,
      });
      this.polName.set("");
      this.notice.emit("Approval rule saved and active immediately (WORM-audited).");
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async togglePolicy(p: ApprovalPolicy) {
    this.error.emit(undefined);
    try {
      await api.toggleApprovalPolicy(p.policy_id, !p.enabled);
      this.reload.emit();
    } catch (err) {
      this.error.emit((err as Error).message);
    }
  }

  protected async runSimulation() {
    this.error.emit(undefined);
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
      this.error.emit((err as Error).message);
    }
  }
}
