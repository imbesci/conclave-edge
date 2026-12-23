import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from "@angular/core";

import { AdminViewComponent } from "./admin-view";
import {
  api,
  ApiError,
  type Person,
  signedInAs,
  signInAs,
  type Space,
} from "./api";
import { ComplianceViewComponent } from "./compliance-view";
import { HlmBadgeDirective, HlmButtonDirective, HlmInputDirective } from "./hlm";
import { InboxViewComponent } from "./inbox-view";
import { SkillsViewComponent } from "./skills-view";
import { SpaceViewComponent } from "./space-view";
import { TaskDetailComponent } from "./task-detail";
import { ThemeService } from "./theme";
import { AvatarComponent, IconComponent } from "./ui";

@Component({
  selector: "conclave-sign-in",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButtonDirective, HlmInputDirective, IconComponent],
  template: `
    <div class="dialog signin card">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px">
        <div class="brand"><span class="logo">Co</span>Conclave</div>
        <button hlmBtn variant="ghost" size="icon" type="button"
          [attr.aria-label]="theme.isDark() ? 'Switch to light mode' : 'Switch to dark mode'"
          [title]="theme.isDark() ? 'Light mode' : 'Dark mode'"
          (click)="theme.toggle()">
          <conclave-icon [name]="theme.isDark() ? 'sun' : 'moon'" [size]="16" />
        </button>
      </div>
      <h2>Sign in (local development)</h2>
      <p class="lbl">On AWS your company sign-in does this. Locally, pick who you are.</p>
      <div class="chips">
        @for (p of quick; track p) {
          <button class="chip" type="button" (click)="pick(p)">{{ p }}</button>
        }
      </div>
      <form class="actions" style="justify-content: stretch" (submit)="$event.preventDefault(); who() && pick(who())">
        <input hlmInput class="flex-1"
          [value]="who()" (input)="who.set($any($event.target).value)" placeholder="Or type a person's id" aria-label="Person id" />
        <button hlmBtn variant="default" type="submit">Sign in</button>
      </form>
    </div>
  `,
})
export class SignInComponent {
  protected readonly theme = inject(ThemeService);
  readonly done = output<void>();
  protected readonly quick = ["ana", "ben", "chloe", "dana", "elena", "frank"];
  protected readonly who = signal("");

  protected pick(p: string) {
    signInAs(p);
    this.done.emit();
  }
}

@Component({
  selector: "conclave-new-room",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AvatarComponent],
  host: { class: "main", style: "padding: 28px; overflow-y: auto" },
  template: `
    <div style="display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; max-width: 1020px">
      <form class="card" aria-label="Start a private room" style="flex: 2 1 460px; display: flex; flex-direction: column; gap: 18px"
        (submit)="$event.preventDefault(); make()">
        <div>
          <h1 style="margin: 0; font-size: 22px; font-weight: 600">Start a private room</h1>
          <p style="margin: 6px 0 0; font-size: 14px; color: var(--soft)">
            Agents in a private room use only data every member can access.
          </p>
        </div>
        <label class="field">
          Room name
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
          <button class="btn primary" type="submit" [disabled]="!name().trim()">Create room</button>
          <button class="btn" type="button" (click)="closed.emit()">Cancel</button>
        </div>
      </form>

      <section class="card" aria-label="Division spaces you can join" style="flex: 1 1 280px">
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

@Component({
  selector: "conclave-root",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AdminViewComponent,
    AvatarComponent,
    ComplianceViewComponent,
    HlmBadgeDirective,
    HlmButtonDirective,
    IconComponent,
    InboxViewComponent,
    NewRoomComponent,
    SignInComponent,
    SkillsViewComponent,
    SpaceViewComponent,
    TaskDetailComponent,
  ],
  template: `
    @if (me() === null) {
      <conclave-sign-in (done)="start()" />
    } @else if (me(); as me) {
      <div class="app">
        <nav class="nav" [class.mobile-open]="mobileTab() === 'spaces'" aria-label="Spaces">
          <div class="brand-row">
            <div class="brand"><span class="logo">Co</span>Conclave</div>
            <button hlmBtn variant="ghost" size="icon" type="button"
              [attr.aria-label]="theme.isDark() ? 'Switch to light mode' : 'Switch to dark mode'"
              [title]="theme.isDark() ? 'Switch to light mode' : 'Switch to dark mode'"
              (click)="theme.toggle()">
              <conclave-icon [name]="theme.isDark() ? 'sun' : 'moon'" [size]="15" />
            </button>
          </div>
          <label class="sr-only" for="space-search">Search spaces</label>
          <div class="nav-search-wrap">
            <conclave-icon class="nav-search-icon" name="search" [size]="14" />
            <input id="space-search" class="nav-search" [value]="search()" (input)="search.set($any($event.target).value)" placeholder="Search spaces" />
          </div>

          <button class="ri" type="button" style="margin-top: 4px" [attr.aria-current]="view() === 'inbox' ? 'page' : null"
            (click)="openInbox()">
            <conclave-icon name="inbox" />Inbox
            @if (pendingCount() > 0) {
              <span hlmBadge variant="warning" class="ml-auto">{{ pendingCount() }}</span>
            }
          </button>
          <button class="ri" type="button" [attr.aria-current]="view() === 'skills' ? 'page' : null"
            (click)="openSkills()">
            <conclave-icon name="wand" />Skills &amp; prompts
          </button>
          <button class="ri" type="button" [attr.aria-current]="view() === 'compliance' ? 'page' : null"
            (click)="openCompliance()">
            <conclave-icon name="shield" />Compliance
          </button>
          @if (hasAdminRole()) {
            <button class="ri" type="button" [attr.aria-current]="view() === 'admin' ? 'page' : null"
              (click)="openAdmin()">
              <conclave-icon name="term" />Admin config
            </button>
          }

          <div class="sec">Personal</div>
          @if (personal(); as p) {
            <button class="ri" type="button" [attr.aria-current]="view() === 'space' && current() === p.space_id ? 'page' : null"
              (click)="selectSpace(p.space_id)">
              <conclave-icon name="user" />My workspace
            </button>
          }

          <div class="sec">Private rooms</div>
          @for (s of filteredRooms(); track s.space_id) {
            <button class="ri" type="button" [attr.aria-current]="view() === 'space' && current() === s.space_id ? 'page' : null"
              (click)="selectSpace(s.space_id)">
              <conclave-icon name="lock" />{{ s.name }}
            </button>
          }
          <button class="ri add" type="button" [attr.aria-current]="view() === 'new-room' ? 'page' : null" (click)="openNewRoom()">
            <conclave-icon name="plus" [size]="14" />Start a room
          </button>

          <div class="sec">Division spaces</div>
          @for (s of filteredDivisions(); track s.space_id) {
            <button class="ri" type="button" [attr.aria-current]="view() === 'space' && current() === s.space_id ? 'page' : null"
              (click)="selectSpace(s.space_id)">
              <span aria-hidden="true" style="width: 15px; text-align: center; color: var(--muted-text)">#</span>{{ s.name }}
            </button>
          }
          @for (s of filteredJoinable(); track s.space_id) {
            <button class="ri" type="button" (click)="join(s.space_id)">
              <span aria-hidden="true" style="width: 15px; text-align: center; color: var(--muted-text)">#</span>
              <span style="color: var(--muted-text)">{{ s.name }}</span><span class="join">Join</span>
            </button>
          }
          @if (navError()) {
            <p class="error" style="padding: 0 10px">{{ navError() }}</p>
          }
          <div class="me">
            <conclave-avatar [pid]="me.principal_id" [name]="me.display_name" />
            <span class="truncate">{{ me.display_name }}</span>
            @if (devSignIn()) {
              <button hlmBtn variant="outline" size="sm" type="button" (click)="switchUser()">Switch</button>
            }
          </div>
        </nav>

        @if (view() === "inbox") {
          @defer {
            <conclave-inbox [displayName]="me.display_name" (openSpace)="selectSpace($event)" />
          } @loading {
            <main class="main"><div class="welcome">Loading inbox…</div></main>
          }
        } @else if (view() === "skills") {
          @defer {
            <conclave-skills-view [me]="me" [spaces]="spaces()" (openSpace)="selectSpace($event)" />
          } @loading {
            <main class="main"><div class="welcome">Loading skills library…</div></main>
          }
        } @else if (view() === "compliance") {
          @defer {
            <conclave-compliance [isCompliance]="!!me.is_compliance" />
          } @loading {
            <main class="main"><div class="welcome">Loading compliance view…</div></main>
          }
        } @else if (view() === "admin") {
          @defer {
            <conclave-admin [roles]="me.roles ?? []" [spaces]="spaces()" (openSpace)="selectSpace($event)" (spacesChanged)="refreshSpaces()" />
          } @loading {
            <main class="main"><div class="welcome">Loading admin configuration…</div></main>
          }
        } @else if (view() === "new-room") {
          <conclave-new-room [me]="me.principal_id" [divisions]="allDivisions()" (closed)="closeNewRoom()"
            (made)="opened($event)" (openDivision)="selectSpace($event)" (joinDivision)="join($event)" />
        } @else if (view() === "task" && activeTaskId(); as tid) {
          @defer {
            <conclave-task-detail [taskId]="tid" [me]="me.principal_id" (back)="closeTask()" />
          } @loading {
            <main class="main"><div class="welcome">Loading task details…</div></main>
          }
        } @else if (current(); as id) {
          <conclave-space [spaceId]="id" [me]="me.principal_id" [allSpaces]="spaces()"
            (left)="backToPersonal()" (openTask)="openTask($event)" (openSpace)="selectSpace($event)"
            (startRoom)="openNewRoom()" (openSkills)="openSkills()" />
        } @else {
          <main class="main"><div class="welcome">Pick a space.</div></main>
        }

        <nav class="mobile-nav" aria-label="Main">
          <button type="button" [class.active]="mobileTab() === 'inbox'" (click)="openInbox()">
            Inbox @if (pendingCount() > 0) { ({{ pendingCount() }}) }
          </button>
          <button type="button" [class.active]="mobileTab() === 'spaces'" (click)="mobileTab.set('spaces')">Spaces</button>
          <button type="button" [class.active]="mobileTab() === 'room'" (click)="mobileTab.set('room'); view() === 'inbox' && current() && selectSpace(current()!)">
            Current
          </button>
          <button type="button"
            [attr.aria-label]="theme.isDark() ? 'Switch to light mode' : 'Switch to dark mode'"
            (click)="theme.toggle()">
            <conclave-icon [name]="theme.isDark() ? 'sun' : 'moon'" [size]="16" />
          </button>
        </nav>
      </div>
    }
  `,
})
export class AppComponent {
  protected readonly theme = inject(ThemeService);
  private readonly spaceView = viewChild(SpaceViewComponent);
  /** undefined while loading, null when nobody is signed in. */
  protected readonly me = signal<Person | null | undefined>(undefined);
  protected readonly spaces = signal<Space[]>([]);
  protected readonly current = signal<string | undefined>(undefined);
  protected readonly view = signal<
    "space" | "inbox" | "skills" | "compliance" | "admin" | "new-room" | "task"
  >("space");
  protected readonly hasAdminRole = computed(() => Boolean((this.me()?.roles ?? []).length || this.me()?.is_compliance));
  protected readonly activeTaskId = signal<string | undefined>(undefined);
  protected readonly mobileTab = signal<"room" | "inbox" | "spaces">("room");
  protected readonly search = signal("");
  protected readonly pendingCount = signal(0);
  protected readonly navError = signal<string | undefined>(undefined);
  protected readonly devSignIn = signal(Boolean(signedInAs()));

  private readonly joined = computed(() =>
    this.spaces().filter((s) => s.member),
  );
  protected readonly personal = computed(() =>
    this.joined().find((s) => s.kind === "personal"),
  );
  protected readonly rooms = computed(() =>
    this.joined().filter((s) => s.kind === "private"),
  );
  protected readonly divisions = computed(() =>
    this.joined().filter((s) => s.kind === "division"),
  );
  protected readonly joinable = computed(() =>
    this.spaces().filter((s) => !s.member),
  );
  protected readonly allDivisions = computed(() =>
    this.spaces().filter((s) => s.kind === "division"),
  );

  private matchesSearch(name: string) {
    const q = this.search().trim().toLowerCase();
    return !q || name.toLowerCase().includes(q);
  }
  protected readonly filteredRooms = computed(() =>
    this.rooms().filter((s) => this.matchesSearch(s.name)),
  );
  protected readonly filteredDivisions = computed(() =>
    this.divisions().filter((s) => this.matchesSearch(s.name)),
  );
  protected readonly filteredJoinable = computed(() =>
    this.joinable().filter((s) => this.matchesSearch(s.name)),
  );

  constructor() {
    void this.start();
    effect((onCleanup) => {
      if (!this.me()) return;
      const poll = () =>
        void api
          .approvals()
          .then((a) => this.pendingCount.set(a.length))
          .catch(() => undefined);
      poll();
      const id = setInterval(poll, 5000);
      onCleanup(() => clearInterval(id));
    });
  }

  protected async start() {
    try {
      this.me.set(await api.me());
      this.devSignIn.set(Boolean(signedInAs()));
      const s = await this.refresh();
      this.current.update(
        (c) => c ?? s.find((x) => x.kind === "personal")?.space_id,
      );
      this.view.set("space");
    } catch {
      this.me.set(null);
    }
  }

  private async refresh(): Promise<Space[]> {
    const s = await api.spaces();
    this.spaces.set(s);
    return s;
  }

  private canLeaveActiveView(): boolean {
    return this.spaceView()?.confirmDiscardIfDirty() ?? true;
  }

  protected selectSpace(id: string) {
    if (this.view() === "space" && this.current() === id) {
      this.mobileTab.set("room");
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.navError.set(undefined);
    this.current.set(id);
    this.view.set("space");
    this.mobileTab.set("room");
  }

  protected openInbox() {
    if (this.view() === "inbox") {
      this.mobileTab.set("inbox");
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.view.set("inbox");
    this.mobileTab.set("inbox");
  }

  protected openSkills() {
    if (this.view() === "skills") {
      this.mobileTab.set("room");
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.view.set("skills");
    this.mobileTab.set("room");
  }

  protected openCompliance() {
    if (this.view() === "compliance") {
      this.mobileTab.set("room");
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.view.set("compliance");
    this.mobileTab.set("room");
  }

  protected openAdmin() {
    if (this.view() === "admin") {
      this.mobileTab.set("room");
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.view.set("admin");
    this.mobileTab.set("room");
  }

  protected refreshSpaces() {
    void this.refresh();
  }

  protected openNewRoom() {
    if (this.view() === "new-room") {
      this.mobileTab.set("room");
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.view.set("new-room");
    this.mobileTab.set("room");
  }

  protected closeNewRoom() {
    this.view.set("space");
  }

  protected openTask(taskId: string) {
    if (!this.canLeaveActiveView()) return;
    this.activeTaskId.set(taskId);
    this.view.set("task");
    this.mobileTab.set("room");
  }

  protected closeTask() {
    this.activeTaskId.set(undefined);
    this.view.set("space");
  }

  protected async join(id: string) {
    if (!this.canLeaveActiveView()) return;
    this.navError.set(undefined);
    try {
      await api.join(id);
      await this.refresh();
      this.current.set(id);
      this.view.set("space");
      this.mobileTab.set("room");
    } catch (err) {
      this.navError.set((err as Error).message);
    }
  }

  protected async opened(id: string) {
    await this.refresh();
    this.selectSpace(id);
  }

  protected async backToPersonal() {
    const s = await this.refresh();
    const pid = s.find((x) => x.kind === "personal")?.space_id ?? "";
    this.navError.set(undefined);
    this.current.set(pid);
    this.view.set("space");
    this.mobileTab.set("room");
  }

  protected switchUser() {
    if (!this.canLeaveActiveView()) return;
    signInAs(null);
    this.current.set(undefined);
    this.me.set(null);
  }
}
