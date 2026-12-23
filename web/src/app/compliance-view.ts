import { ChangeDetectionStrategy, Component, effect, input, signal } from "@angular/core";

import {
  api,
  getCachedCompliance,
  getCacheEpoch,
  setCachedCompliance,
  type AuditExport,
  type ReleaseRequest,
  type WallCrossing,
} from "./api";
import { LineageModalComponent } from "./lineage-modal";
import { IconComponent, time } from "./ui";

@Component({
  selector: "conclave-compliance",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, LineageModalComponent],
  host: { class: "main", style: "padding: 24px 28px; overflow-y: auto" },
  template: `
    <div style="max-width: 960px; width: 100%; display: flex; flex-direction: column; gap: 18px">
      <header style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px">
        <div>
          <h1 style="margin: 0; font-size: 22px; font-weight: 600; display: flex; align-items: center; gap: 8px">
            <conclave-icon name="shield" color="var(--accent-ink)" />Compliance &amp; governance
          </h1>
          <div class="lbl" style="margin-top: 2px">
            {{ isCompliance() ? "Compliance officer console · wall-crossings, controlled releases, WORM audit chain" : "Your wall-crossing and release requests" }}
          </div>
        </div>
        <div style="display: flex; gap: 6px">
          <button class="btn small" type="button" [class.primary]="tab() === 'wall'" (click)="tab.set('wall')">
            Wall-crossings ({{ crossings().length }})
          </button>
          <button class="btn small" type="button" [class.primary]="tab() === 'releases'" (click)="tab.set('releases')">
            Releases ({{ releases().length }})
          </button>
          @if (isCompliance()) {
            <button class="btn small" type="button" [class.primary]="tab() === 'audit'" (click)="tab.set('audit'); loadAudit()">
              WORM Audit
            </button>
          }
        </div>
      </header>

      @if (error()) {
        <div class="alert-box" role="alert">{{ error() }}</div>
      }

      @if (tab() === "wall") {
        @if (loading() && !crossings().length) {
          @for (_ of [1, 2]; track _) {
            <div class="skel-card" aria-hidden="true">
              <span class="skel" style="height: 15px; width: 58%"></span>
              <span class="skel" style="height: 12px; width: 82%"></span>
            </div>
          }
        } @else {
        @for (wc of crossings(); track wc.crossing_id) {
          <article class="card" [class.warn]="wc.status === 'pending'">
            <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; align-items: center">
              <div>
                <b>{{ wc.principal_name || wc.principal_id }}</b> → <b>{{ wc.space_name || wc.space_id }}</b>
                <span class="lbl"> · requested by {{ wc.requester_name || wc.requested_by }} · {{ wc.duration_hours }}h window</span>
              </div>
              <span class="pill" [class]="wc.status === 'approved' ? 'done' : wc.status">{{ wc.status }}</span>
            </div>
            <p style="margin: 8px 0 0; font-size: 14px; color: var(--soft)"><b>Purpose:</b> {{ wc.purpose }}</p>
            @if (wc.expires_at) {
              <div class="lbl" style="margin-top: 6px">Expires: {{ wc.expires_at }} · approved by {{ wc.approver }}</div>
            }
            @if (isCompliance()) {
              <div style="display: flex; gap: 8px; margin-top: 12px">
                @if (wc.status === "pending") {
                  <button class="btn primary small" type="button" (click)="decideCrossing(wc, true)">Approve &amp; admit</button>
                  <button class="btn small" type="button" (click)="decideCrossing(wc, false)">Decline</button>
                } @else if (wc.status === "approved") {
                  <button class="btn small" type="button" (click)="revokeCrossing(wc)">Revoke wall-crossing now</button>
                }
              </div>
            }
          </article>
        } @empty {
          <div class="card empty">No wall-crossing requests.</div>
        }
        }
      } @else if (tab() === "releases") {
        @if (loading() && !releases().length) {
          @for (_ of [1, 2]; track _) {
            <div class="skel-card" aria-hidden="true">
              <span class="skel" style="height: 15px; width: 54%"></span>
              <span class="skel" style="height: 12px; width: 88%"></span>
            </div>
          }
        } @else {
        @for (rel of releases(); track rel.release_id) {
          <article class="card" [class.warn]="rel.status === 'pending'">
            <div style="display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; align-items: center">
              <div>
                <b>{{ rel.source_space_name || rel.source_space_id }}</b> → <b>{{ rel.target_space_name || rel.target_space_id }}</b>
                <span class="lbl"> · requested by {{ rel.requester_name || rel.requested_by }}</span>
              </div>
              <span class="pill" [class]="rel.status === 'approved' ? 'done' : rel.status">{{ rel.status }}</span>
            </div>
            <p style="margin: 8px 0; font-size: 13px; color: var(--soft)"><b>Justification:</b> {{ rel.justification }}</p>
            @if (rel.label_details?.length) {
              <div class="chips" style="margin-bottom: 10px">
                @for (ld of rel.label_details!; track ld.label_id) {
                  <span class="chip" style="cursor: default">
                    L{{ ld.label_id }}: all={{ ld.all_of.join(",") || "∅" }} any={{ ld.any_of.join(",") || "∅" }}
                  </span>
                }
              </div>
            }
            <div class="detail-grid" style="margin-top: 8px">
              @if (rel.original_text) {
                <div style="border: 1px solid var(--alert-line); background: var(--card); border-radius: 8px; padding: 10px 12px">
                  <div class="lbl" style="font-weight: 600; color: var(--alert-ink); margin-bottom: 4px">Original (restricted)</div>
                  <div style="font-size: 13px; white-space: pre-wrap">{{ rel.original_text }}</div>
                </div>
              }
              <div style="border: 1px solid var(--ok-line); background: var(--card); border-radius: 8px; padding: 10px 12px">
                <div class="lbl" style="font-weight: 600; color: var(--ok-ink); margin-bottom: 4px">Redacted draft for release</div>
                <div style="font-size: 13px; white-space: pre-wrap">{{ rel.redacted_text }}</div>
              </div>
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px">
              @if (isCompliance() && rel.status === "pending") {
                <button class="btn primary small" type="button" (click)="decideRelease(rel, true)">Approve &amp; release</button>
                <button class="btn small" type="button" (click)="decideRelease(rel, false)">Decline</button>
              }
              <button class="btn small" type="button" (click)="lineageMsgId.set(rel.released_message_id || rel.source_message_id)">
                Inspect lineage
              </button>
            </div>
          </article>
        } @empty {
          <div class="card empty">No controlled release requests.</div>
        }
        }
      } @else if (tab() === "audit" && isCompliance()) {
        <div class="card" style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px">
          <div>
            <b>WORM Audit Export (SEC 17a-4 / FINRA 4511)</b>
            <div class="lbl">Tamper-evident hash-chained JSONL bundles across transcripts, reads, token mints, approvals &amp; governance events.</div>
          </div>
          <div style="display: flex; gap: 8px">
            <button class="btn primary small" type="button" (click)="exportNow()">Export WORM batch now</button>
            <button class="btn small" type="button" (click)="verifyChain()">Verify hash chain</button>
          </div>
        </div>
        @if (verifyResult(); as v) {
          <div [class]="v.valid ? 'safe-note' : 'alert-box'" style="margin: 0">
            @if (v.valid) {
              Chain valid · {{ v.checked }} WORM batch(es) verified · head {{ v.head_hash }}
            } @else {
              Verification failed: {{ v.error }}
            }
          </div>
        }
        @for (ex of exports(); track ex.export_id) {
          <article class="card">
            <div style="display: flex; justify-content: space-between; gap: 8px; align-items: center">
              <b>Batch #{{ ex.batch_seq }} · {{ ex.record_count }} records</b>
              <span class="lbl">{{ when(ex.created_at) }}</span>
            </div>
            <div class="mono" style="font-size: 12px; margin-top: 6px">
              bundle: {{ ex.bundle_hash }}<br />
              prev:   {{ ex.prev_hash }}<br />
              uri:    {{ ex.s3_uri }}
            </div>
          </article>
        } @empty {
          <div class="card empty">No WORM audit batches exported yet. Click "Export WORM batch now" to create the first batch.</div>
        }
      }
    </div>

    @if (lineageMsgId(); as mid) {
      <conclave-lineage-modal [messageId]="mid" (closed)="lineageMsgId.set(undefined)" />
    }
  `,
})
export class ComplianceViewComponent {
  readonly isCompliance = input(false);

  protected readonly tab = signal<"wall" | "releases" | "audit">("wall");
  protected readonly crossings = signal<WallCrossing[]>(getCachedCompliance()?.crossings ?? []);
  protected readonly releases = signal<ReleaseRequest[]>(getCachedCompliance()?.releases ?? []);
  protected readonly loading = signal(!getCachedCompliance());
  protected readonly exports = signal<AuditExport[]>([]);
  protected readonly verifyResult = signal<{ valid: boolean; checked: number; head_hash?: string; error?: string } | undefined>(undefined);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly lineageMsgId = signal<string | undefined>(undefined);
  protected readonly when = time;

  constructor() {
    effect(() => {
      void this.loadAll();
    });
  }

  protected async loadAll() {
    const ep = getCacheEpoch();
    this.error.set(undefined);
    try {
      const [wc, rel] = await Promise.all([api.wallCrossings(), api.releases()]);
      if (ep !== getCacheEpoch()) return;
      this.crossings.set(wc);
      this.releases.set(rel);
      setCachedCompliance(wc, rel, ep);
    } catch (err) {
      if (ep === getCacheEpoch()) this.error.set((err as Error).message);
    } finally {
      if (ep === getCacheEpoch()) this.loading.set(false);
    }
  }

  protected async loadAudit() {
    if (!this.isCompliance()) return;
    this.exports.set(await api.auditExports());
  }

  protected async decideCrossing(wc: WallCrossing, allow: boolean) {
    this.error.set(undefined);
    try {
      await api.decideWallCrossing(wc.crossing_id, allow);
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async revokeCrossing(wc: WallCrossing) {
    this.error.set(undefined);
    try {
      await api.revokeWallCrossing(wc.crossing_id);
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async decideRelease(rel: ReleaseRequest, allow: boolean) {
    this.error.set(undefined);
    try {
      await api.decideRelease(rel.release_id, allow);
      await this.loadAll();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async exportNow() {
    this.error.set(undefined);
    try {
      await api.auditExportNow();
      await this.loadAudit();
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }

  protected async verifyChain() {
    this.error.set(undefined);
    try {
      this.verifyResult.set(await api.auditVerify());
    } catch (err) {
      this.error.set((err as Error).message);
    }
  }
}
