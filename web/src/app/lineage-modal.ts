import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal } from "@angular/core";

import { api, type LineageGraph } from "./api";
import { IconComponent } from "./ui";

const ORDER = ["space", "source", "task", "artifact", "approval", "release", "message"];
const LABELS: Record<string, string> = {
  space: "Space & epoch",
  source: "Source records",
  task: "Agent tasks",
  artifact: "Exported artifacts",
  approval: "Approvals & actions",
  release: "Compliance release",
  message: "Delivered messages",
};

@Component({
  selector: "conclave-lineage-modal",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  host: {
    style: "display: contents",
    "(window:keydown.escape)": "onEscape($event)",
  },
  template: `
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Provenance and lineage" (click)="closed.emit()">
      <div class="dialog" style="max-width: 720px; max-height: 85vh; overflow-y: auto" (click)="$event.stopPropagation()">
        <div style="display: flex; justify-content: space-between; align-items: center">
          <h2 style="display: flex; align-items: center; gap: 8px">
            <conclave-icon name="shield" color="var(--accent-ink)" />Provenance &amp; lineage
          </h2>
          <button class="btn small" type="button" (click)="closed.emit()">×</button>
        </div>

        @if (error()) {
          <div class="alert-box">{{ error() }}</div>
        } @else if (graph(); as g) {
          <div class="lbl">
            Space {{ g.space_id }} · epoch {{ g.epoch }} · {{ g.nodes.length }} nodes · {{ g.edges.length }} links
            @if (g.compliance_view) { · Compliance full view }
          </div>

          @for (group of grouped(); track group.kind) {
            <div style="border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; background: var(--panel)">
              <div style="font-size: 12px; font-weight: 600; color: var(--muted-text); margin-bottom: 8px; text-transform: uppercase">
                {{ group.label }}
              </div>
              <div style="display: flex; flex-direction: column; gap: 6px">
                @for (n of group.nodes; track n.id) {
                  <div class="row" style="margin: 0; justify-content: space-between; flex-wrap: wrap">
                    <span><b>{{ n.title }}</b></span>
                    @if (n["label"]) {
                      <span class="mono" style="font-size: 11px">
                        all={{ n["label"].all_of.join(",") || "∅" }} any={{ n["label"].any_of.join(",") || "∅" }}
                      </span>
                    } @else if (n["requested_by"]) {
                      <span class="lbl">by {{ n["requested_by"] }}</span>
                    } @else if (n["approver"]) {
                      <span class="lbl">approver: {{ n["approver"] }}</span>
                    }
                  </div>
                }
              </div>
            </div>
          }

          @if (g.edges.length) {
            <div style="border-top: 1px solid var(--line); padding-top: 10px">
              <div class="lbl" style="font-weight: 600; margin-bottom: 6px">Flow edges</div>
              <div class="mono" style="font-size: 12px; line-height: 1.6">
                @for (e of g.edges; track e.from + e.relation + e.to) {
                  <div>{{ e.from }} —[{{ e.relation }}]→ {{ e.to }}</div>
                }
              </div>
            </div>
          }
        } @else {
          <div class="lbl">Tracing provenance…</div>
        }

        <div class="actions">
          <button class="btn" type="button" (click)="closed.emit()">Close</button>
        </div>
      </div>
    </div>
  `,
})
export class LineageModalComponent {
  readonly messageId = input<string | undefined>(undefined);
  readonly artifactId = input<string | undefined>(undefined);
  readonly taskId = input<string | undefined>(undefined);
  readonly closed = output<void>();

  protected readonly graph = signal<LineageGraph | undefined>(undefined);
  protected readonly error = signal<string | undefined>(undefined);

  protected readonly grouped = computed(() => {
    const g = this.graph();
    if (!g) return [];
    return ORDER.map((kind) => ({
      kind,
      label: LABELS[kind] ?? kind,
      nodes: g.nodes.filter((n) => n.kind === kind),
    })).filter((x) => x.nodes.length > 0);
  });

  constructor() {
    effect(() => {
      const m = this.messageId();
      const a = this.artifactId();
      const t = this.taskId();
      if (!m && !a && !t) return;
      this.graph.set(undefined);
      this.error.set(undefined);
      void api
        .lineage({ message_id: m, artifact_id: a, task_id: t })
        .then((res) => this.graph.set(res))
        .catch((err) => this.error.set((err as Error).message));
    });
  }

  protected onEscape(e: Event) {
    e.preventDefault();
    e.stopPropagation();
    this.closed.emit();
  }
}
