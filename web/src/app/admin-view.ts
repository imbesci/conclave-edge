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

import { AdminApprovalsTabComponent } from "./admin/admin-approvals-tab";
import { AdminBridgesTabComponent } from "./admin/admin-bridges-tab";
import { AdminDivisionsTabComponent } from "./admin/admin-divisions-tab";
import { AdminPlatformTabComponent } from "./admin/admin-platform-tab";
import { AdminPlaybooksTabComponent } from "./admin/admin-playbooks-tab";
import {
  api,
  getCachedAdmin,
  getCacheEpoch,
  setCachedAdmin,
  type ApprovalPolicy,
  type ChannelBinding,
  type ConnectorConfig,
  type Division,
  type PlatformConfig,
  type Playbook,
  type ProviderSecretStatus,
  type RoleGrant,
  type ScheduleStatus,
  type Space,
} from "./api";
import { CitationDrawerComponent, type CitationTarget } from "./citation-drawer";
import { DiffDrawerComponent, type DiffRequest } from "./diff-drawer";
import { LineageModalComponent } from "./lineage-modal";
import type { AdminTab } from "./router";
import { IconComponent } from "./ui";

@Component({
  selector: "conclave-admin",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AdminApprovalsTabComponent,
    AdminBridgesTabComponent,
    AdminDivisionsTabComponent,
    AdminPlatformTabComponent,
    AdminPlaybooksTabComponent,
    CitationDrawerComponent,
    DiffDrawerComponent,
    IconComponent,
    LineageModalComponent,
  ],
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
          <button class="btn small" type="button" [class.primary]="tab() === 'approvals'" (click)="selectTab('approvals')">
            Approval rules ({{ policies().length }})
          </button>
          <button class="btn small" type="button" [class.primary]="tab() === 'playbooks'" (click)="selectTab('playbooks')">
            Playbooks ({{ playbooks().length }})
          </button>
          <button class="btn small" type="button" [class.primary]="tab() === 'bridges'" (click)="selectTab('bridges')">
            Channel bridges ({{ bindings().length }})
          </button>
          @if (divisions().length) {
            <button class="btn small" type="button" [class.primary]="tab() === 'divisions'" (click)="selectTab('divisions')">
              Divisions ({{ divisions().length }})
            </button>
          }
          @if (isPlatform() || isCompliance()) {
            <button class="btn small" type="button" [class.primary]="tab() === 'platform'" (click)="selectTab('platform')">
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

      <!-- LOW-A & LOW-B: Keep admin tabs mounted with [hidden] so in-flight mutations (like freeze/unfreeze)
           never drop outputs (NG0953), and one-time HMAC bridge secrets & draft forms survive tab round trips. -->
      <div class="admin-tab-pane" [hidden]="tab() !== 'approvals'">
        <conclave-admin-approvals-tab
          [policies]="policies()"
          [myDivisions]="myDivisions()"
          [simSpaces]="simSpaces()"
          [isPlatform]="isPlatform()"
          [isCompliance]="isCompliance()"
          (reload)="loadAll()"
          (notice)="notice.set($event)"
          (error)="error.set($event)" />
      </div>
      <div class="admin-tab-pane" [hidden]="tab() !== 'playbooks'">
        <conclave-admin-playbooks-tab
          [playbooks]="playbooks()"
          [schedules]="schedules()"
          [divisions]="divisions()"
          [myDivisions]="myDivisions()"
          [spaces]="spaces()"
          [divisionSpaces]="divisionSpaces()"
          [isPlatform]="isPlatform()"
          (reload)="loadAll()"
          (notice)="notice.set($event)"
          (error)="error.set($event)"
          (openSpace)="openSpace.emit($event)"
          (compareRuns)="comparingRun.set($event)" />
      </div>
      <div class="admin-tab-pane" [hidden]="tab() !== 'bridges'">
        <conclave-admin-bridges-tab
          [bindings]="bindings()"
          [bridgeableSpaces]="bridgeableSpaces()"
          (reload)="loadAll()"
          (notice)="notice.set($event)"
          (error)="error.set($event)" />
      </div>
      @if (divisions().length) {
        <div class="admin-tab-pane" [hidden]="tab() !== 'divisions'">
          <conclave-admin-divisions-tab
            [divisions]="divisions()"
            [myDivisions]="myDivisions()"
            [divisionSpaces]="divisionSpaces()"
            [isPlatform]="isPlatform()"
            [isCompliance]="isCompliance()"
            (reload)="loadAll()"
            (spacesChanged)="spacesChanged.emit()"
            (notice)="notice.set($event)"
            (error)="error.set($event)" />
        </div>
      }
      @if (isPlatform() || isCompliance()) {
        <div class="admin-tab-pane" [hidden]="tab() !== 'platform'">
          <conclave-admin-platform-tab
            [platform]="platform()"
            [connectors]="connectors()"
            [providerSecrets]="providerSecrets()"
            [isPlatform]="isPlatform()"
            (reload)="loadAll()"
            (secretUpdated)="onSecretUpdated($event)"
            (notice)="notice.set($event)"
            (error)="error.set($event)" />
        </div>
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
  readonly activeTab = input<AdminTab>("approvals");
  readonly tabChange = output<AdminTab>();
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
  protected readonly comparingRun = signal<DiffRequest | undefined>(undefined);
  protected readonly inspectingCitation = signal<CitationTarget | undefined>(undefined);
  protected readonly lineageMsgId = signal<string | undefined>(undefined);
  protected readonly bindings = signal<ChannelBinding[]>(this.initialAdmin?.bindings ?? []);
  protected readonly adminDivSpaces = signal<Space[]>(this.initialAdmin?.adminDivSpaces ?? []);
  protected readonly divisions = signal<Division[]>(this.initialAdmin?.divisions ?? []);
  protected readonly platform = signal<PlatformConfig | undefined>(this.initialAdmin?.platform);
  protected readonly connectors = signal<ConnectorConfig[]>(this.initialAdmin?.connectors ?? []);
  protected readonly providerSecrets = signal<Record<string, ProviderSecretStatus>>(
    this.initialAdmin?.secrets ?? {},
  );
  protected readonly notice = signal<string | undefined>(undefined);
  protected readonly error = signal<string | undefined>(undefined);

  constructor() {
    effect(() => {
      const requested = this.activeTab();
      untracked(() => {
        if (requested === "platform" && !(this.isPlatform() || this.isCompliance())) {
          this.tab.set("approvals");
        } else if (this.tab() !== requested) {
          this.tab.set(requested);
        }
      });
    });
    effect(() => {
      this.roles();
      untracked(() => {
        if (this.tab() === "platform" && !(this.isPlatform() || this.isCompliance())) {
          this.tab.set("approvals");
        }
        void this.loadAll();
      });
    });
  }

  protected selectTab(t: AdminTab) {
    if (this.tab() === t) return;
    this.tab.set(t);
    this.tabChange.emit(t);
  }

  protected onSecretUpdated(ev: { provider: string; status: ProviderSecretStatus }) {
    this.providerSecrets.update((m) => ({ ...m, [ev.provider]: ev.status }));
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
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }
}
