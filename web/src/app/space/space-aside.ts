import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from "@angular/core";

import {
  api,
  type Approval,
  type Artifact,
  type Message,
  type PresenceViewer,
  type RoomMemory,
  type SpaceDetail,
} from "../api";
import { HlmBadgeDirective } from "../hlm";
import { AvatarComponent, formatApprovalAction, IconComponent, nameOf } from "../ui";

@Component({
  selector: "conclave-task-row",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button class="row row-btn" type="button" (click)="m().task_id && open.emit(m().task_id!)">
      <span class="dot" [class]="status() || 'idle'"></span>
      <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">{{ m().body["prompt"] }}</span>
    </button>
  `,
})
export class TaskRowComponent {
  readonly m = input.required<Message>();
  readonly status = input<string | undefined>(undefined);
  readonly open = output<string>();
}

@Component({
  selector: "conclave-aside",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AvatarComponent, HlmBadgeDirective, IconComponent, TaskRowComponent],
  host: {
    class: "aside",
    "[class.mobile-drawer-open]": "mobileOpen()",
    "[class.sidebar-resizing]": "resizing()",
    "[style.--aside-w.px]": "asideWidth()",
    role: "complementary",
    "aria-label": "Space activity",
  },
  template: `
    <div class="aside-resizer" role="separator" aria-orientation="vertical" aria-label="Drag to resize details sidebar"
      title="Drag to resize sidebar"
      (pointerdown)="startResize($event)"
      (pointermove)="onResize($event)"
      (pointerup)="endResize($event)"
      (pointercancel)="endResize($event)"></div>
    @if (mobileOpen()) {
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--line)">
        <b style="font-size: 14px">Room details</b>
        <button class="btn small" type="button" aria-label="Close room details" (click)="closeMobile.emit()">×</button>
      </div>
    }
    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px">
      <h2 style="margin: 0; display: flex; align-items: center; gap: 6px">
        <conclave-icon name="pin" [size]="12" />Pinned context
      </h2>
      <button class="link-btn" type="button" style="font-size: 11.5px" (click)="addingPin.set(!addingPin())">
        {{ addingPin() ? "Cancel" : "+ Pin note" }}
      </button>
    </div>
    @if (addingPin()) {
      <form class="mem-card" style="gap: 6px" (submit)="submitPin($event)">
        <input style="height: 30px; border: 1px solid var(--line-strong); border-radius: 6px; padding: 0 8px; font: inherit; font-size: 12px; background: var(--card); color: var(--text)"
          [value]="pinTitle()" (input)="pinTitle.set($any($event.target).value)" placeholder="Short title (e.g. Base case)" />
        <textarea rows="2" style="border: 1px solid var(--line-strong); border-radius: 6px; padding: 6px 8px; font: inherit; font-size: 12px; background: var(--card); color: var(--text); resize: vertical"
          [value]="pinBody()" (input)="pinBody.set($any($event.target).value)" placeholder="Deal convention or assumption inherited by agents…" required></textarea>
        <div style="display: flex; justify-content: flex-end; gap: 6px">
          <button class="btn primary small" type="submit" [disabled]="!pinBody().trim()">Pin</button>
        </div>
      </form>
    }
    @if (!memoriesLoaded() && !memories().length) {
      <div class="skel skel-row" aria-hidden="true"></div>
      <div class="skel skel-row" style="width: 82%" aria-hidden="true"></div>
    } @else {
    @for (mem of memories(); track mem.memory_id) {
      <div class="mem-card">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px">
          <b style="font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">
            {{ mem.title || "Pinned note" }}
          </b>
          <button class="link-btn" type="button" style="font-size: 11px; color: var(--muted-text)"
            title="Unpin from room context" (click)="unpinMemory.emit(mem.memory_id)">×</button>
        </div>
        <div class="mem-body">{{ mem.body }}</div>
        <div class="lbl" style="font-size: 11px; display: flex; justify-content: space-between; gap: 6px; flex-wrap: wrap">
          <span>{{ mem.created_by_name || mem.created_by }} · e{{ mem.epoch }}</span>
          @if (mem.agent_visible === false) {
            <span style="color: var(--warn-ink)" title="Pinned before a newer room member joined; hidden from newer members and agents">Pre-join</span>
          } @else if (mem.label_ids.length) {
            <span>{{ mem.label_ids.length }} label{{ mem.label_ids.length === 1 ? "" : "s" }}</span>
          }
        </div>
      </div>
    } @empty {
      <div class="empty">Pin key answers or assumptions so agents inherit them automatically.</div>
    }
    }

    <h2>Room tasks</h2>
    @for (m of tasks(); track m.message_id) {
      <conclave-task-row [m]="m" [status]="m.task_id ? taskStatuses()[m.task_id] : undefined" (open)="openTask.emit($event)" />
    } @empty {
      <div class="empty">No tasks yet.</div>
    }
    @if (waitingApprovals().length) {
      <h2>Waiting on someone</h2>
      @for (ap of waitingApprovals(); track ap.message_id) {
        <div class="row">
          <span>{{ formatAction(ap.body["action"], ap.body["tool"]) }} · waiting on {{ ap.body["approver"] === me() ? "you" : approverName(ap.body["approver"]) }}</span>
        </div>
      }
    }
    <div style="display: flex; align-items: center; justify-content: space-between; margin: 20px 0 8px">
      <h2 style="margin: 0">Files &amp; Artifacts</h2>
      @if (files().length >= 2) {
        <button class="link-btn" type="button" style="font-size: 11.5px; display: inline-flex; align-items: center; gap: 4px"
          (click)="comparingFiles.set(!comparingFiles())">
          <conclave-icon name="compare" [size]="12" />{{ comparingFiles() ? "Close" : "Compare…" }}
        </button>
      }
    </div>
    @if (comparingFiles() && files().length >= 2) {
      <form class="mem-card" style="gap: 6px" (submit)="submitCompare($event)">
        <select class="field-select" style="height: 30px; font-size: 12px" aria-label="Left artifact" (change)="cmpLeft.set($any($event.target).value)">
          @for (f of files(); track f.artifact_id) {
            <option [value]="f.artifact_id" [selected]="f.artifact_id === cmpLeft()">{{ f.title || f.name }} (v{{ f.version ?? 1 }})</option>
          }
        </select>
        <select class="field-select" style="height: 30px; font-size: 12px" aria-label="Right artifact" (change)="cmpRight.set($any($event.target).value)">
          @for (f of files(); track f.artifact_id) {
            <option [value]="f.artifact_id" [selected]="f.artifact_id === cmpRight()">{{ f.title || f.name }} (v{{ f.version ?? 1 }})</option>
          }
        </select>
        <button class="btn primary small" type="submit" [disabled]="!cmpLeft() || !cmpRight() || cmpLeft() === cmpRight()">
          Compare versions
        </button>
      </form>
    }
    @if (!filesLoaded() && !files().length) {
      <div class="skel skel-row" aria-hidden="true"></div>
      <div class="skel skel-row" style="width: 78%" aria-hidden="true"></div>
    } @else {
    @for (f of files(); track f.artifact_id) {
      <div class="row">
        <button class="link-btn" type="button" style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); display: inline-flex; align-items: center; gap: 6px"
          (click)="preview.emit(f.artifact_id)" [title]="(f.title || f.name) + ' · ' + (f.render_mode || f.kind)">
          <span class="art-mini-tag">{{ (f.render_mode || f.kind).slice(0, 4).toUpperCase() }}</span>
          <span style="overflow: hidden; text-overflow: ellipsis">{{ f.title || f.name }}</span>
          @if ((f.version ?? 1) > 1) {
            <span class="lbl">v{{ f.version }}</span>
          }
        </button>
        <button class="btn small" type="button" title="Download" (click)="download(f)">↓</button>
      </div>
    } @empty {
      <div class="empty">Drop PDF, Word, Excel, PowerPoint, or CSV files here, or generate interactive charts.</div>
    }
    }
    <h2>Sandbox</h2>
    <div style="font-size: 13px; color: var(--soft); padding: 0 10px; line-height: 1.6">
      Ready · {{ files().length }} {{ files().length === 1 ? "file" : "files" }}
    </div>
    @if (space().kind === "private") {
      <h2>What changed</h2>
      <p style="margin: 0; padding: 0 10px; font-size: 13px; line-height: 1.55; color: var(--soft)">
        When people join or leave, agents start a new context for the people now in the room. Nobody is told what anyone else can or can't see.
      </p>
    }
    <h2>People</h2>
    @if (!space().people.length && !peopleLoaded()) {
      <div class="skel skel-row" aria-hidden="true"></div>
      <div class="skel skel-row" style="width: 70%" aria-hidden="true"></div>
    } @else {
    @for (p of space().people; track p.principal_id) {
      <div class="row">
        <span class="av-wrap" [class.online]="onlineSet().has(p.principal_id)">
          <conclave-avatar [pid]="p.principal_id" [name]="p.display_name" />
          @if (onlineSet().has(p.principal_id)) {
            <span class="presence-dot" title="Viewing now"></span>
          }
        </span>
        <span style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap">
          {{ p.display_name }}{{ p.principal_id === me() ? " (you)" : "" }}
        </span>
        @if (onlineSet().has(p.principal_id)) {
          <span hlmBadge variant="success">Live</span>
        }
      </div>
    }
    }
    @if (mobileOpen() && space().kind !== "personal") {
      <div style="margin-top: 20px; padding-top: 12px; border-top: 1px solid var(--line)">
        <button class="btn small" type="button" style="width: 100%; border-color: var(--alert-line); color: var(--alert-ink)"
          (click)="leaveRoom.emit()">
          Leave {{ space().kind === "division" ? "space" : "room" }}
        </button>
      </div>
    }
  `,
})
export class AsideComponent {
  readonly space = input.required<SpaceDetail>();
  readonly messages = input.required<Message[]>();
  readonly files = input.required<Artifact[]>();
  readonly memories = input<RoomMemory[]>([]);
  readonly taskStatuses = input<Record<string, string>>({});
  readonly filesLoaded = input<boolean>(true);
  readonly memoriesLoaded = input<boolean>(true);
  readonly peopleLoaded = input<boolean>(true);
  readonly presence = input<PresenceViewer[]>([]);
  readonly approvals = input<Approval[]>([]);
  readonly me = input.required<string>();
  readonly mobileOpen = input<boolean>(false);
  readonly closeMobile = output<void>();
  readonly leaveRoom = output<void>();
  readonly openTask = output<string>();
  readonly preview = output<string>();
  readonly addMemory = output<{ title: string; body: string }>();
  readonly unpinMemory = output<string>();
  readonly compareFiles = output<{ leftId: string; rightId: string }>();

  protected readonly formatAction = formatApprovalAction;
  protected readonly asideWidth = signal(this.loadAsideWidth());
  protected readonly resizing = signal(false);
  private dragStartX = 0;
  private dragStartW = 280;

  private loadAsideWidth(): number {
    try {
      const v = Number(localStorage.getItem("conclave.asideWidth"));
      if (Number.isFinite(v) && v >= 220 && v <= 520) return Math.round(v);
    } catch {
      /* ignore */
    }
    return 280;
  }

  protected startResize(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.resizing.set(true);
    this.dragStartX = e.clientX;
    this.dragStartW = this.asideWidth();
  }

  protected onResize(e: PointerEvent) {
    if (!this.resizing()) return;
    const maxW = typeof window !== "undefined" ? Math.min(520, Math.floor(window.innerWidth * 0.42)) : 520;
    const w = Math.round(Math.max(220, Math.min(maxW, this.dragStartW + (this.dragStartX - e.clientX))));
    this.asideWidth.set(w);
  }

  protected endResize(e: PointerEvent) {
    if (!this.resizing()) return;
    this.resizing.set(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    try {
      localStorage.setItem("conclave.asideWidth", String(this.asideWidth()));
    } catch {
      /* ignore */
    }
  }

  protected readonly addingPin = signal(false);
  protected readonly pinTitle = signal("");
  protected readonly pinBody = signal("");
  protected readonly comparingFiles = signal(false);
  protected readonly cmpLeft = signal("");
  protected readonly cmpRight = signal("");

  protected readonly onlineSet = computed(() => new Set(this.presence().map((v) => v.principal_id)));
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

  constructor() {
    effect(() => {
      const all = this.files();
      if (all.length >= 2) {
        if (!all.some((u) => u.artifact_id === this.cmpLeft())) {
          this.cmpLeft.set(all[1]!.artifact_id);
        }
        if (!all.some((u) => u.artifact_id === this.cmpRight())) {
          this.cmpRight.set(all[0]!.artifact_id);
        }
      }
    });
  }

  protected approverName(id: string) {
    return nameOf(this.space().people, id);
  }

  protected download(f: Artifact) {
    void api.download(f).catch(() => undefined);
  }

  protected submitPin(e: Event) {
    e.preventDefault();
    const b = this.pinBody().trim();
    if (!b) return;
    this.addMemory.emit({ title: this.pinTitle().trim(), body: b });
    this.pinTitle.set("");
    this.pinBody.set("");
    this.addingPin.set(false);
  }

  protected submitCompare(e: Event) {
    e.preventDefault();
    if (!this.cmpLeft() || !this.cmpRight() || this.cmpLeft() === this.cmpRight()) return;
    this.compareFiles.emit({ leftId: this.cmpLeft(), rightId: this.cmpRight() });
    this.comparingFiles.set(false);
  }
}
