import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from "@angular/core";

import { api, ApiError, type Person, type Space } from "./api";
import { AvatarComponent } from "./ui";

@Component({
  selector: "conclave-new-room",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AvatarComponent],
  host: { class: "main page-pad" },
  template: `
    <div style="display: flex; flex-wrap: wrap; gap: 18px; align-items: flex-start; max-width: 1020px; width: 100%">
      <form class="card" aria-label="Start a space" style="flex: 2 1 min(460px, 100%); min-width: 0; display: flex; flex-direction: column; gap: 16px"
        (submit)="$event.preventDefault(); make()">
        <div>
          <h1 style="margin: 0; font-size: 22px; font-weight: 600">Start a space</h1>
          <p style="margin: 6px 0 0; font-size: 14px; color: var(--soft)">
            Agents in a shared space use only data every member can access.
          </p>
        </div>
        <label class="field">
          Space name
          <input [value]="name()" (input)="name.set($any($event.target).value)" placeholder="e.g. Q4 credit review" autofocus />
        </label>
        <div>
          <label class="field">
            Invite people
            <input [value]="q()" (input)="q.set($any($event.target).value)" placeholder="Add a name or id" />
          </label>
          <div class="pick" style="margin-top: 10px">
            @for (p of people(); track p.principal_id) {
              @let chk = checks()[p.principal_id];
              <label class="person-row" [class.blocked]="chk && !chk.allowed">
                <input type="checkbox" [disabled]="chk && !chk.allowed" [checked]="picked().includes(p.principal_id)"
                  (change)="toggle(p.principal_id, $any($event.target).checked)" />
                <conclave-avatar [pid]="p.principal_id" [name]="p.display_name" />
                <span style="flex: 1">{{ p.display_name }}</span>
                @if (chk) {
                  <span style="font-size: 13px; font-weight: 500" [style.color]="chk.allowed ? 'var(--ok-ink)' : 'var(--alert-ink)'">
                    {{ chk.allowed ? "Can join" : "Can't join" }}
                  </span>
                }
              </label>
            }
          </div>
          @if (blockedPeople().length) {
            <div class="alert-box" role="alert" style="margin-top: 10px">
              An information barrier prevents {{ blockedPeople().join(", ") }} from sharing this room. Compliance can approve a wall-crossing for a specific purpose.
            </div>
          }
        </div>

        <div class="scope" style="margin: 0">
          <b>No preview of what agents will use</b>
          <p>
            Conclave never shows how adding or removing someone changes the room's data, so nobody can probe a colleague's access by trial invites.
          </p>
        </div>

        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        <div style="display: flex; gap: 8px">
          <button class="btn primary" type="submit" [disabled]="!name().trim()">Create space</button>
          <button class="btn" type="button" (click)="closed.emit()">Cancel</button>
        </div>
      </form>

      <section class="card" aria-label="Division spaces you can join" style="flex: 1 1 min(280px, 100%); min-width: 0">
        <h2 style="margin: 0; font-size: 16px; font-weight: 600">Division spaces</h2>
        <p style="margin: 6px 0 14px; font-size: 13px; color: var(--soft); line-height: 1.5">
          Their data is set by an admission policy, so it doesn't change as people come and go. You only see spaces you're invited to or can join.
        </p>
        <div style="display: flex; flex-direction: column; gap: 8px">
          @for (sp of divisions(); track sp.space_id) {
            <div class="person-row">
              <span style="flex: 1"># {{ sp.name }}</span>
              @if (sp.member) {
                <button class="btn small" type="button" (click)="openDivision.emit(sp.space_id)">Open</button>
              } @else {
                <button class="btn small" type="button" (click)="joinDivision.emit(sp.space_id)">Join</button>
              }
            </div>
          } @empty {
            <div class="empty">No division spaces available.</div>
          }
        </div>
      </section>
    </div>
  `,
})
export class NewRoomComponent {
  readonly me = input.required<string>();
  readonly divisions = input<Space[]>([]);
  readonly closed = output<void>();
  readonly made = output<string>();
  readonly openDivision = output<string>();
  readonly joinDivision = output<string>();

  protected readonly name = signal("");
  protected readonly q = signal("");
  protected readonly people = signal<Person[]>([]);
  protected readonly checks = signal<
    Record<string, { allowed: boolean; reason: string | null }>
  >({});
  protected readonly picked = signal<string[]>([]);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly blockedPeople = computed(() =>
    this.people()
      .filter((p) => this.checks()[p.principal_id]?.allowed === false)
      .map((p) => p.display_name),
  );

  constructor() {
    effect((onCleanup) => {
      const q = this.q();
      const me = this.me();
      let cancelled = false;
      const t = setTimeout(async () => {
        // Never auto-probe barrier status on directory search (M3); check only when explicitly selected.
        const list = (await api.people(q)).filter((x) => x.principal_id !== me);
        if (!cancelled) this.people.set(list);
      }, 150);
      onCleanup(() => {
        cancelled = true;
        clearTimeout(t);
      });
    });
  }

  protected async toggle(id: string, on: boolean) {
    if (!on) {
      this.picked.update((s) => s.filter((x) => x !== id));
      return;
    }
    const chk = await api
      .checkInvite(id)
      .catch(() => ({ allowed: true, reason: null }));
    this.checks.update((m) => ({ ...m, [id]: chk }));
    if (chk.allowed) {
      this.picked.update((s) => (s.includes(id) ? s : [...s, id]));
    }
  }

  protected async make() {
    if (!this.name().trim()) return;
    this.error.set(undefined);
    try {
      const r = await api.newRoom(this.name().trim(), this.picked());
      this.made.emit(r.space_id);
    } catch (e) {
      this.error.set(
        e instanceof ApiError && e.status === 403
          ? "An information barrier prevents one of the people you picked from joining."
          : (e as Error).message,
      );
    }
  }
}
