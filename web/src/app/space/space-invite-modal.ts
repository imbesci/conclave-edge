import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  output,
  signal,
  untracked,
} from "@angular/core";

import { api, ApiError, type Person } from "../api";
import { AvatarComponent } from "../ui";

@Component({
  selector: "conclave-invite-modal",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AvatarComponent],
  host: { style: "display: contents" },
  template: `
    <div class="overlay" role="dialog" aria-modal="true" aria-label="Invite people" (click)="closed.emit()">
      <div class="dialog" (click)="$event.stopPropagation()">
        <h2>Invite to {{ spaceName() }}</h2>
        <label class="field">
          Find person
          <input [value]="inviteQ()" (input)="inviteQ.set($any($event.target).value)" placeholder="Search by name" autofocus />
        </label>
        <div class="pick">
          @for (p of inviteMatches(); track p.principal_id) {
            <div class="person-row" [class.blocked]="inviteChecks()[p.principal_id]?.allowed === false">
              <conclave-avatar [pid]="p.principal_id" [name]="p.display_name" />
              <span style="flex: 1">{{ p.display_name }}</span>
              @if (inviteChecks()[p.principal_id]?.allowed === false) {
                <button class="btn small" type="button" style="border-color: var(--alert-line); color: var(--alert-ink)"
                  (click)="wcCandidate.set(p)">Request wall-crossing</button>
              } @else {
                <button class="btn small" type="button" (click)="addMember(p.principal_id)">Add</button>
              }
            </div>
          }
        </div>
        @if (wcCandidate(); as cand) {
          <form style="display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 10px; background: var(--bg)"
            (submit)="submitWallCrossing($event, cand.principal_id)">
            <div style="font-size: 13px; font-weight: 600">Request wall-crossing for {{ cand.display_name }}</div>
            <label class="field">
              Business purpose
              <input [value]="wcPurpose()" (input)="wcPurpose.set($any($event.target).value)" placeholder="e.g. Q4 credit committee diligence" />
            </label>
            <label class="field">
              Window (hours)
              <input type="number" min="1" max="720" [value]="wcHours()" (input)="wcHours.set(+$any($event.target).value || 72)" />
            </label>
            <div style="display: flex; gap: 8px">
              <button class="btn primary small" type="submit" [disabled]="!wcPurpose().trim()">Submit to Compliance</button>
              <button class="btn small" type="button" (click)="wcCandidate.set(undefined)">Cancel</button>
            </div>
          </form>
        }
        @if (wcNotice()) {
          <div class="safe-note" style="margin: 0">{{ wcNotice() }}</div>
        }
        @if (inviteError()) {
          <div class="alert-box" role="alert">{{ inviteError() }}</div>
        }
        <p class="lbl">
          Conclave never previews how adding someone changes what agents can use. Adding someone starts a new epoch.
        </p>
        <div class="actions">
          <button class="btn" type="button" (click)="closed.emit()">Close</button>
        </div>
      </div>
    </div>
  `,
})
export class SpaceInviteModalComponent {
  readonly spaceId = input.required<string>();
  readonly spaceName = input.required<string>();
  readonly members = input<string[]>([]);
  readonly closed = output<void>();
  readonly added = output<void>();

  protected readonly inviteQ = signal("");
  protected readonly inviteMatches = signal<Person[]>([]);
  protected readonly inviteChecks = signal<Record<string, { allowed: boolean; reason: string | null }>>({});
  protected readonly inviteError = signal<string | undefined>(undefined);
  protected readonly wcCandidate = signal<Person | undefined>(undefined);
  protected readonly wcPurpose = signal("");
  protected readonly wcHours = signal(72);
  protected readonly wcNotice = signal<string | undefined>(undefined);

  constructor() {
    effect(() => {
      this.spaceId();
      untracked(() => {
        this.inviteQ.set("");
        this.inviteMatches.set([]);
        this.inviteChecks.set({});
        this.inviteError.set(undefined);
        this.wcCandidate.set(undefined);
        this.wcPurpose.set("");
        this.wcNotice.set(undefined);
      });
    });
    effect((onCleanup) => {
      const q = this.inviteQ();
      const mems = this.members();
      let cancelled = false;
      const t = setTimeout(async () => {
        // Never auto-probe barrier status on search results (M3): barrier check runs only when adding a specific person.
        const people = (await api.people(q)).filter((x) => !mems.includes(x.principal_id));
        if (!cancelled) this.inviteMatches.set(people);
      }, 180);
      onCleanup(() => {
        cancelled = true;
        clearTimeout(t);
      });
    });
  }

  protected async submitWallCrossing(e: Event, pid: string) {
    e.preventDefault();
    this.inviteError.set(undefined);
    this.wcNotice.set(undefined);
    try {
      await api.requestWallCrossing(pid, this.spaceId(), this.wcPurpose().trim(), this.wcHours());
      this.wcCandidate.set(undefined);
      this.wcPurpose.set("");
      this.wcNotice.set("Wall-crossing request submitted to Compliance for approval.");
    } catch (err) {
      this.inviteError.set((err as Error).message);
    }
  }

  protected async addMember(pid: string) {
    this.inviteError.set(undefined);
    try {
      await api.invite(this.spaceId(), pid);
      this.inviteQ.set("");
      this.added.emit();
      this.closed.emit();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        this.inviteChecks.update((m) => ({
          ...m,
          [pid]: { allowed: false, reason: err.message },
        }));
      }
      this.inviteError.set((err as Error).message);
    }
  }
}
