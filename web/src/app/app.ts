import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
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
  bearerToken,
  getCacheEpoch,
  invalidateSpaceCache,
  prefetchAdmin,
  prefetchCompliance,
  prefetchInbox,
  prefetchSkills,
  prefetchSpace,
  setBearerToken,
  setCacheOwner,
  type Person,
  signedInAs,
  signInAs,
  type Space,
} from "./api";
import { ComplianceViewComponent } from "./compliance-view";
import { HlmBadgeDirective, HlmButtonDirective, HlmInputDirective } from "./hlm";
import { InboxViewComponent } from "./inbox-view";
import { NewRoomComponent } from "./new-room";
import { parseRoute, routePath, type AdminTab, type AppRoute } from "./router";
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
      @if (mode() === "entra") {
        <h2>Sign in with Microsoft Entra ID</h2>
        <p class="lbl" style="line-height: 1.5">
          In production, your Entra ID reverse proxy (App Proxy / oauth2-proxy / Easy Auth) injects the signed token header automatically.
          If your session expired, retry SSO or paste a short-lived Entra Bearer token (kept in session memory only).
        </p>
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        <div class="actions" style="justify-content: flex-start; margin-bottom: 10px">
          <button hlmBtn variant="default" type="button" (click)="done.emit()">Retry SSO sign-in</button>
        </div>
        <form class="actions" style="justify-content: stretch" (submit)="submitBearer($event)">
          <input hlmInput class="flex-1" type="password" autocomplete="off"
            [value]="token()" (input)="token.set($any($event.target).value)"
            placeholder="Paste Entra ID Bearer JWT…" aria-label="Entra ID Bearer token" />
          <button hlmBtn variant="outline" type="submit" [disabled]="!token().trim()">Sign in</button>
        </form>
      } @else if (mode() === "alb") {
        <h2>Corporate SSO sign-in required</h2>
        <p class="lbl" style="line-height: 1.5">
          Your AWS Load Balancer OIDC session is missing or expired. Retry if you already re-signed in, or reload to authenticate with your identity provider.
        </p>
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
        <div class="actions" style="justify-content: flex-start; gap: 8px">
          <button hlmBtn variant="default" type="button" (click)="done.emit()">Retry session</button>
          <button hlmBtn variant="outline" type="button" (click)="reload()">Reload for SSO</button>
        </div>
      } @else {
        <h2>Sign in (local development)</h2>
        <p class="lbl">On AWS your company sign-in does this. Locally, pick who you are.</p>
        @if (error()) {
          <p class="error">{{ error() }}</p>
        }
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
      }
    </div>
  `,
})
export class SignInComponent {
  protected readonly theme = inject(ThemeService);
  readonly mode = input<"dev" | "alb" | "entra">("dev");
  readonly error = input<string | undefined>(undefined);
  readonly done = output<void>();
  protected readonly quick = ["ana", "ben", "chloe", "dana", "elena", "frank"];
  protected readonly who = signal("");
  protected readonly token = signal("");

  protected pick(p: string) {
    setBearerToken(null);
    signInAs(p);
    this.done.emit();
  }

  protected submitBearer(e: Event) {
    e.preventDefault();
    const t = this.token().trim();
    if (!t) return;
    signInAs(null);
    setBearerToken(t);
    this.token.set("");
    this.done.emit();
  }

  protected reload() {
    location.reload();
  }
}

@Component({
  selector: "conclave-root",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    "(window:keydown.escape)": "mobileNavOpen() && mobileNavOpen.set(false)",
    "(window:resize)": "onWindowResize()",
    "(window:popstate)": "onPopState()",
  },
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
      <conclave-sign-in [mode]="authMode()" [error]="signInError()" (done)="start()" />
    } @else if (me(); as me) {
      <div class="app">
        @if (mobileNavOpen()) {
          <div class="mobile-nav-scrim" (click)="mobileNavOpen.set(false)" aria-hidden="true"></div>
        }
        <nav #navEl class="nav" [class.mobile-open]="mobileNavOpen()"
          [class.sidebar-resizing]="navResizing()"
          [style.--nav-w.px]="navWidth()"
          [attr.role]="mobileNavOpen() ? 'dialog' : null"
          [attr.aria-modal]="mobileNavOpen() ? 'true' : null"
          tabindex="-1"
          aria-label="Spaces">
          <div class="nav-resizer" role="separator" aria-orientation="vertical" aria-label="Drag to resize navigation sidebar"
            title="Drag to resize sidebar"
            (pointerdown)="startNavResize($event)"
            (pointermove)="onNavResize($event)"
            (pointerup)="endNavResize($event)"
            (pointercancel)="endNavResize($event)"></div>
          <div class="brand-row">
            <div class="brand"><span class="logo">Co</span>Conclave</div>
            <div style="display: flex; align-items: center; gap: 4px">
              <button hlmBtn variant="ghost" size="icon" type="button"
                [attr.aria-label]="theme.isDark() ? 'Switch to light mode' : 'Switch to dark mode'"
                [title]="theme.isDark() ? 'Switch to light mode' : 'Switch to dark mode'"
                (click)="theme.toggle()">
                <conclave-icon [name]="theme.isDark() ? 'sun' : 'moon'" [size]="15" />
              </button>
              <button hlmBtn variant="ghost" size="icon" type="button" class="mobile-nav-close"
                aria-label="Close spaces menu" (click)="mobileNavOpen.set(false)">
                <conclave-icon name="x" [size]="16" />
              </button>
            </div>
          </div>
          <label class="sr-only" for="space-search">Search spaces</label>
          <div class="nav-search-wrap">
            <conclave-icon class="nav-search-icon" name="search" [size]="14" />
            <input id="space-search" class="nav-search" [value]="search()" (input)="search.set($any($event.target).value)" placeholder="Search spaces" />
          </div>

          <button class="ri" type="button" style="margin-top: 3px" [attr.aria-current]="view() === 'inbox' ? 'page' : null"
            (pointerenter)="schedulePrefetch(prefetchInboxFn)" (pointerleave)="cancelPrefetch()" (focus)="schedulePrefetch(prefetchInboxFn)"
            (click)="openInbox()">
            <conclave-icon name="inbox" [size]="13" />Inbox
            @if (pendingCount() > 0) {
              <span hlmBadge variant="warning" class="ml-auto">{{ pendingCount() }}</span>
            }
          </button>
          <button class="ri" type="button" [attr.aria-current]="view() === 'skills' ? 'page' : null"
            (pointerenter)="schedulePrefetch(prefetchSkillsFn)" (pointerleave)="cancelPrefetch()" (focus)="schedulePrefetch(prefetchSkillsFn)"
            (click)="openSkills()">
            <conclave-icon name="wand" [size]="13" />Skills &amp; prompts
          </button>
          <button class="ri" type="button" [attr.aria-current]="view() === 'compliance' ? 'page' : null"
            (pointerenter)="schedulePrefetch(prefetchComplianceFn)" (pointerleave)="cancelPrefetch()" (focus)="schedulePrefetch(prefetchComplianceFn)"
            (click)="openCompliance()">
            <conclave-icon name="shield" [size]="13" />Compliance
          </button>
          @if (hasAdminRole()) {
            <button class="ri" type="button" [attr.aria-current]="view() === 'admin' ? 'page' : null"
              (pointerenter)="schedulePrefetch(prefetchAdminFn)" (pointerleave)="cancelPrefetch()" (focus)="schedulePrefetch(prefetchAdminFn)"
              (click)="openAdmin()">
              <conclave-icon name="term" [size]="13" />Admin config
            </button>
          }

          <div class="sec-row">
            <div class="sec">Personal</div>
            <button class="sec-act" type="button" title="New personal session" aria-label="New personal session"
              [disabled]="creatingPersonal()" (click)="createPersonalSession()">
              <conclave-icon name="plus" [size]="13" />
            </button>
          </div>
          @if (idlePersonal().length) {
            @if (workingPersonal().length || personalSessions().length > 1) {
              <div class="nav-subsec">Idle ({{ idlePersonal().length }})</div>
            }
            @for (p of idlePersonal(); track p.space_id) {
              <div class="session-item" [class.is-active]="view() === 'space' && current() === p.space_id">
                @if (renamingSpaceId() === p.space_id) {
                  <form class="session-rename-form" (submit)="saveSessionRename($event, p.space_id)">
                    <input #sessionRenameInput class="session-rename-input" [value]="renameText()" (input)="renameText.set($any($event.target).value)"
                      (keydown.escape)="cancelSessionRename()" (blur)="commitSessionRenameOnBlur(p.space_id)" aria-label="Rename session" />
                  </form>
                } @else {
                  <button class="ri" type="button" [attr.aria-current]="view() === 'space' && current() === p.space_id ? 'page' : null"
                    (pointerenter)="scheduleSpacePrefetch(p.space_id)" (pointerleave)="cancelPrefetch()" (focus)="scheduleSpacePrefetch(p.space_id)"
                    (click)="selectSpace(p.space_id)">
                    <conclave-icon name="user" [size]="13" />
                    <span class="session-label">{{ p.name }}</span>
                    @if (p.activity_state === "needs_input") {
                      <span class="status-pill needs-input">Approval</span>
                      <span class="unread-dot" title="Waiting for your approval" aria-label="Waiting for your approval"></span>
                    } @else if (hasUnseenReview(p)) {
                      <span class="unread-dot" title="New reply to review" aria-label="Unread reply"></span>
                    }
                  </button>
                  <div class="session-acts">
                    <button class="session-act-btn" type="button" title="Rename session" aria-label="Rename session"
                      (click)="startSessionRename(p)">
                      <conclave-icon name="edit" [size]="11" />
                    </button>
                    @if (personalSessions().length > 1) {
                      <button class="session-act-btn" type="button" title="Archive session" aria-label="Archive session"
                        (click)="archiveSession(p)">
                        <conclave-icon name="archive" [size]="11" />
                      </button>
                    }
                  </div>
                }
              </div>
            }
          }
          @if (workingPersonal().length) {
            <div class="nav-subsec">Working ({{ workingPersonal().length }})</div>
            @for (p of workingPersonal(); track p.space_id) {
              <div class="session-item" [class.is-active]="view() === 'space' && current() === p.space_id">
                @if (renamingSpaceId() === p.space_id) {
                  <form class="session-rename-form" (submit)="saveSessionRename($event, p.space_id)">
                    <input #sessionRenameInput class="session-rename-input" [value]="renameText()" (input)="renameText.set($any($event.target).value)"
                      (keydown.escape)="cancelSessionRename()" (blur)="commitSessionRenameOnBlur(p.space_id)" aria-label="Rename session" />
                  </form>
                } @else {
                  <button class="ri" type="button" [attr.aria-current]="view() === 'space' && current() === p.space_id ? 'page' : null"
                    (pointerenter)="scheduleSpacePrefetch(p.space_id)" (pointerleave)="cancelPrefetch()" (focus)="scheduleSpacePrefetch(p.space_id)"
                    (click)="selectSpace(p.space_id)">
                    <span class="dot running" style="width: 6px; height: 6px"></span>
                    <span class="session-label">{{ p.name }}</span>
                  </button>
                  <div class="session-acts">
                    <button class="session-act-btn" type="button" title="Rename session" aria-label="Rename session"
                      (click)="startSessionRename(p)">
                      <conclave-icon name="edit" [size]="11" />
                    </button>
                    @if (personalSessions().length > 1) {
                      <button class="session-act-btn" type="button" title="Archive session" aria-label="Archive session"
                        (click)="archiveSession(p)">
                        <conclave-icon name="archive" [size]="11" />
                      </button>
                    }
                  </div>
                }
              </div>
            }
          }
          <button class="ri" type="button" style="font-size: 11.5px; min-height: 24px; color: var(--muted-text)"
            (click)="toggleArchived()">
            <conclave-icon name="archive" [size]="11" />
            <span>{{ showArchived() ? "Hide archived" : "Archived sessions" }}</span>
            @if (archivedPersonal().length) {
              <span class="ml-auto lbl">{{ archivedPersonal().length }}</span>
            }
          </button>
          @if (showArchived()) {
            @for (ap of archivedPersonal(); track ap.space_id) {
              <div class="ri" style="font-size: 12px; color: var(--muted-text); cursor: default">
                <span class="truncate flex-1" [title]="ap.name">{{ ap.name }}</span>
                <button class="link-btn" type="button" style="font-size: 11px; flex: none" (click)="restoreSession(ap)">Restore</button>
              </div>
            } @empty {
              <div class="lbl" style="padding: 2px 10px 4px">No archived sessions.</div>
            }
          }

          <div class="sec">Spaces</div>
          @for (s of filteredRooms(); track s.space_id) {
            <button class="ri" type="button" [attr.aria-current]="view() === 'space' && current() === s.space_id ? 'page' : null"
              (pointerenter)="scheduleSpacePrefetch(s.space_id)" (pointerleave)="cancelPrefetch()" (focus)="scheduleSpacePrefetch(s.space_id)"
              (click)="selectSpace(s.space_id)">
              <conclave-icon name="lock" [size]="13" />
              <span class="truncate flex-1">{{ s.name }}</span>
              @if (s.activity_state === "working") {
                <span class="dot running" style="width: 6px; height: 6px" title="Agent working"></span>
              }
            </button>
          }
          <button class="ri add" type="button" [attr.aria-current]="view() === 'new-room' ? 'page' : null" (click)="openNewRoom()">
            <conclave-icon name="plus" [size]="13" />Start a space
          </button>

          <div class="sec">Division spaces</div>
          @for (s of filteredDivisions(); track s.space_id) {
            <button class="ri" type="button" [attr.aria-current]="view() === 'space' && current() === s.space_id ? 'page' : null"
              (pointerenter)="scheduleSpacePrefetch(s.space_id)" (pointerleave)="cancelPrefetch()" (focus)="scheduleSpacePrefetch(s.space_id)"
              (click)="selectSpace(s.space_id)">
              <span aria-hidden="true" style="width: 13px; text-align: center; color: var(--muted-text)">#</span>
              <span class="truncate flex-1">{{ s.name }}</span>
              @if (s.activity_state === "working") {
                <span class="dot running" style="width: 6px; height: 6px" title="Agent working"></span>
              }
            </button>
          }
          @for (s of filteredJoinable(); track s.space_id) {
            <button class="ri" type="button" (click)="join(s.space_id)">
              <span aria-hidden="true" style="width: 13px; text-align: center; color: var(--muted-text)">#</span>
              <span class="truncate" style="color: var(--muted-text)">{{ s.name }}</span><span class="join">Join</span>
            </button>
          }
          @if (navError()) {
            <p class="error" style="padding: 0 8px">{{ navError() }}</p>
          }
          <div class="me">
            <conclave-avatar [pid]="me.principal_id" [name]="me.display_name" />
            <span class="truncate">{{ me.display_name }}</span>
            @if (showDevSwitch()) {
              <button hlmBtn variant="outline" size="sm" type="button" (click)="switchUser()">Switch</button>
            } @else if (hasBearerToken()) {
              <button hlmBtn variant="outline" size="sm" type="button" (click)="signOutBearer()">Sign out</button>
            }
          </div>
        </nav>

        @if (view() !== "space") {
          <div class="mobile-view-bar">
            <button class="mobile-menu-btn" type="button" aria-label="Open spaces menu" (click)="mobileNavOpen.set(true)">
              <conclave-icon name="menu" [size]="16" />
              @if (pendingCount() > 0) {
                <span class="menu-unread-dot"></span>
              }
            </button>
            <span class="mobile-view-title">{{ mobileViewTitle() }}</span>
            @if (current()) {
              <button hlmBtn variant="outline" size="sm" type="button" (click)="openCurrentSpace()">Chat</button>
            }
            <button hlmBtn variant="ghost" size="icon" type="button"
              [attr.aria-label]="theme.isDark() ? 'Switch to light mode' : 'Switch to dark mode'"
              (click)="theme.toggle()">
              <conclave-icon [name]="theme.isDark() ? 'sun' : 'moon'" [size]="15" />
            </button>
          </div>
        }

        @if (view() === "inbox") {
          @defer (on immediate) {
            <conclave-inbox [displayName]="me.display_name" (openSpace)="selectSpace($event)" />
          } @loading (after 80ms; minimum 150ms) {
            <main class="main page-pad">
              <div style="max-width: 680px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 12px">
                <span class="skel" style="height: 22px; width: 120px"></span>
                <div class="skel-card"><span class="skel" style="height: 14px; width: 65%"></span><span class="skel" style="height: 12px; width: 90%"></span></div>
                <div class="skel-card"><span class="skel" style="height: 14px; width: 55%"></span><span class="skel" style="height: 12px; width: 82%"></span></div>
              </div>
            </main>
          } @error {
            <main class="main page-pad">
              <div class="card" style="max-width: 460px; margin: 40px auto">
                <h2 style="margin: 0 0 6px; font-size: 16px">Couldn't load Inbox</h2>
                <p class="lbl" style="margin: 0 0 12px">A network hiccup or new deployment prevented loading this view.</p>
                <button hlmBtn variant="default" size="sm" type="button" (click)="reloadApp()">Reload page</button>
              </div>
            </main>
          }
        } @else if (view() === "skills") {
          @defer (on immediate) {
            <conclave-skills-view [me]="me" [spaces]="spaces()" (openSpace)="selectSpace($event)" />
          } @loading (after 80ms; minimum 150ms) {
            <main class="main page-pad">
              <div class="card-grid" style="max-width: 1080px; width: 100%">
                @for (_ of [1, 2, 3, 4]; track _) {
                  <div class="skel-card"><span class="skel" style="height: 15px; width: 60%"></span><span class="skel" style="height: 12px; width: 85%"></span></div>
                }
              </div>
            </main>
          } @error {
            <main class="main page-pad">
              <div class="card" style="max-width: 460px; margin: 40px auto">
                <h2 style="margin: 0 0 6px; font-size: 16px">Couldn't load Skills &amp; Prompts</h2>
                <p class="lbl" style="margin: 0 0 12px">A network hiccup or new deployment prevented loading this view.</p>
                <button hlmBtn variant="default" size="sm" type="button" (click)="reloadApp()">Reload page</button>
              </div>
            </main>
          }
        } @else if (view() === "compliance") {
          @defer (on immediate) {
            <conclave-compliance [isCompliance]="!!me.is_compliance" />
          } @loading (after 80ms; minimum 150ms) {
            <main class="main page-pad">
              <div style="max-width: 960px; width: 100%; display: flex; flex-direction: column; gap: 12px">
                <span class="skel" style="height: 22px; width: 220px"></span>
                <div class="skel-card"><span class="skel" style="height: 14px; width: 60%"></span><span class="skel" style="height: 12px; width: 85%"></span></div>
              </div>
            </main>
          } @error {
            <main class="main page-pad">
              <div class="card" style="max-width: 460px; margin: 40px auto">
                <h2 style="margin: 0 0 6px; font-size: 16px">Couldn't load Compliance</h2>
                <p class="lbl" style="margin: 0 0 12px">A network hiccup or new deployment prevented loading this view.</p>
                <button hlmBtn variant="default" size="sm" type="button" (click)="reloadApp()">Reload page</button>
              </div>
            </main>
          }
        } @else if (view() === "admin") {
          @defer (on immediate) {
            <conclave-admin [roles]="me.roles ?? []" [spaces]="spaces()" [activeTab]="adminTab()"
              (tabChange)="onAdminTabChange($event)" (openSpace)="selectSpace($event)" (spacesChanged)="refreshSpaces()" />
          } @loading (after 80ms; minimum 150ms) {
            <main class="main page-pad">
              <div style="max-width: 1020px; width: 100%; display: flex; flex-direction: column; gap: 12px">
                <span class="skel" style="height: 22px; width: 240px"></span>
                <div class="skel-card"><span class="skel" style="height: 14px; width: 52%"></span><span class="skel" style="height: 12px; width: 88%"></span></div>
              </div>
            </main>
          } @error {
            <main class="main page-pad">
              <div class="card" style="max-width: 460px; margin: 40px auto">
                <h2 style="margin: 0 0 6px; font-size: 16px">Couldn't load Admin config</h2>
                <p class="lbl" style="margin: 0 0 12px">A network hiccup or new deployment prevented loading this view.</p>
                <button hlmBtn variant="default" size="sm" type="button" (click)="reloadApp()">Reload page</button>
              </div>
            </main>
          }
        } @else if (view() === "new-room") {
          @defer (on immediate) {
            <conclave-new-room [me]="me.principal_id" [divisions]="allDivisions()" (closed)="closeNewRoom()"
              (made)="opened($event)" (openDivision)="selectSpace($event)" (joinDivision)="join($event)" />
          }
        } @else if (view() === "task" && activeTaskId(); as tid) {
          @defer (on immediate) {
            <conclave-task-detail [taskId]="tid" [me]="me.principal_id" (back)="closeTask()" />
          } @loading (after 80ms; minimum 150ms) {
            <main class="main page-pad">
              <div style="max-width: 960px; width: 100%; display: flex; flex-direction: column; gap: 12px">
                <span class="skel" style="height: 20px; width: 200px"></span>
                <div class="skel-card"><span class="skel" style="height: 13px; width: 78%"></span><span class="skel" style="height: 13px; width: 62%"></span></div>
              </div>
            </main>
          } @error {
            <main class="main page-pad">
              <div class="card" style="max-width: 460px; margin: 40px auto">
                <h2 style="margin: 0 0 6px; font-size: 16px">Couldn't load task details</h2>
                <p class="lbl" style="margin: 0 0 12px">A network hiccup or new deployment prevented loading this view.</p>
                <button hlmBtn variant="default" size="sm" type="button" (click)="reloadApp()">Reload page</button>
              </div>
            </main>
          }
        } @else if (current(); as id) {
          <conclave-space [spaceId]="id" [initialArtifactId]="routeArtifactId()" [me]="me.principal_id" [allSpaces]="spaces()" [pendingCount]="pendingCount()"
            (openNav)="mobileNavOpen.set(true)"
            (left)="backToPersonal()" (authExpired)="handleAuthExpired()" (openTask)="openTask($event)" (openSpace)="selectSpace($event)"
            (artifactChange)="onSpaceArtifactChange($event)"
            (startRoom)="openNewRoom()" (openSkills)="openSkills()" (activityChanged)="refreshSpaces()" />
        } @else {
          <main class="main"><div class="welcome">Pick a space.</div></main>
        }

        @if (reauthOverlay()) {
          <div class="overlay" role="dialog" aria-modal="true" aria-label="Session expired — sign in again">
            <conclave-sign-in [mode]="authMode()" [error]="signInError()" (done)="completeReauth()" />
          </div>
        }
      </div>
    }
  `,
})
export class AppComponent {
  protected readonly theme = inject(ThemeService);
  private readonly spaceView = viewChild(SpaceViewComponent);
  private readonly navEl = viewChild<ElementRef<HTMLElement>>("navEl");
  private readonly sessionRenameInput = viewChild<ElementRef<HTMLInputElement>>("sessionRenameInput");
  private lastFocusedBeforeNav: HTMLElement | null = null;
  /** undefined while loading, null when nobody is signed in. */
  protected readonly me = signal<Person | null | undefined>(undefined);
  protected readonly authMode = signal<"dev" | "alb" | "entra">("dev");
  protected readonly signInError = signal<string | undefined>(undefined);
  protected readonly reauthOverlay = signal(false);
  protected readonly hasBearerToken = signal(Boolean(bearerToken()));
  protected readonly spaces = signal<Space[]>([]);
  protected readonly showArchived = signal(false);
  protected readonly archivedPersonal = signal<Space[]>([]);
  protected readonly current = signal<string | undefined>(undefined);
  protected readonly view = signal<
    "space" | "inbox" | "skills" | "compliance" | "admin" | "new-room" | "task"
  >("space");
  protected readonly hasAdminRole = computed(() => Boolean((this.me()?.roles ?? []).length || this.me()?.is_compliance));
  protected readonly activeTaskId = signal<string | undefined>(undefined);
  protected readonly adminTab = signal<AdminTab>("approvals");
  protected readonly routeArtifactId = signal<string | undefined>(undefined);
  private lastCommittedUrl = typeof window !== "undefined" ? window.location.pathname : "/";
  protected readonly mobileNavOpen = signal(false);
  protected readonly navWidth = signal(this.loadNavWidth());
  protected readonly navResizing = signal(false);
  private navDragStartX = 0;
  private navDragStartW = 236;

  private loadNavWidth(): number {
    try {
      const v = Number(localStorage.getItem("conclave.navWidth"));
      if (Number.isFinite(v) && v >= 190 && v <= 420) return Math.round(v);
    } catch {
      /* ignore */
    }
    return 236;
  }

  protected startNavResize(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.navResizing.set(true);
    this.navDragStartX = e.clientX;
    this.navDragStartW = this.navWidth();
  }

  protected onNavResize(e: PointerEvent) {
    if (!this.navResizing()) return;
    const w = Math.round(Math.max(190, Math.min(420, this.navDragStartW + (e.clientX - this.navDragStartX))));
    this.navWidth.set(w);
  }

  protected endNavResize(e: PointerEvent) {
    if (!this.navResizing()) return;
    this.navResizing.set(false);
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    try {
      localStorage.setItem("conclave.navWidth", String(this.navWidth()));
    } catch {
      /* ignore */
    }
  }
  protected readonly mobileViewTitle = computed(() => {
    switch (this.view()) {
      case "inbox":
        return "Inbox";
      case "skills":
        return "Skills & prompts";
      case "compliance":
        return "Compliance";
      case "admin":
        return "Admin config";
      case "new-room":
        return "Start a space";
      case "task":
        return "Task detail";
      default:
        return "Conclave";
    }
  });
  protected readonly search = signal("");
  protected readonly pendingCount = signal(0);
  protected readonly navError = signal<string | undefined>(undefined);
  protected readonly devSignIn = signal(Boolean(signedInAs()));
  protected readonly showDevSwitch = computed(() => {
    const mode = this.me()?.auth_mode;
    return mode ? mode === "dev" : this.devSignIn();
  });
  protected readonly creatingPersonal = signal(false);
  protected readonly renamingSpaceId = signal<string | undefined>(undefined);
  protected readonly renameText = signal("");
  private renameOriginal = "";
  private renameCancelled = false;
  private readonly seenAt = signal<Record<string, number>>({});
  private prefetchTimer?: ReturnType<typeof setTimeout>;

  private readonly joined = computed(() =>
    this.spaces().filter((s) => s.member),
  );
  protected readonly personalSessions = computed(() =>
    this.joined().filter((s) => s.kind === "personal"),
  );
  protected readonly workingPersonal = computed(() =>
    this.personalSessions().filter(
      (s) => s.activity_state === "working" && this.matchesSearch(s.name),
    ),
  );
  protected readonly idlePersonal = computed(() =>
    this.personalSessions().filter(
      (s) => s.activity_state !== "working" && this.matchesSearch(s.name),
    ),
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

  protected readonly prefetchInboxFn = () => prefetchInbox();
  protected readonly prefetchSkillsFn = () => prefetchSkills();
  protected readonly prefetchComplianceFn = () => prefetchCompliance();
  protected readonly prefetchAdminFn = () => {
    const roles = this.me()?.roles ?? [];
    const isPlat = roles.some((r) => r.role === "platform_admin");
    const canPlat = isPlat || Boolean(this.me()?.is_compliance) || roles.some((r) => r.role === "compliance_admin");
    prefetchAdmin(canPlat, isPlat);
  };

  /** Lightweight 65ms dwell-hover / focus prefetch (zero external packages). */
  protected schedulePrefetch(fn: () => void) {
    clearTimeout(this.prefetchTimer);
    this.prefetchTimer = setTimeout(fn, 65);
  }

  protected scheduleSpacePrefetch(spaceId: string) {
    this.schedulePrefetch(() => prefetchSpace(spaceId));
  }

  protected cancelPrefetch() {
    clearTimeout(this.prefetchTimer);
  }

  private seenStorageKey(pid: string): string {
    return `conclave.seen.${pid}`;
  }

  private loadSeenMap(pid: string): Record<string, number> {
    try {
      const raw = localStorage.getItem(this.seenStorageKey(pid));
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  private markSpaceSeen(spaceId: string) {
    const pid = this.me()?.principal_id;
    if (!pid || !spaceId) return;
    const now = Date.now();
    this.seenAt.update((m) => {
      const next = { ...m, [spaceId]: now };
      try {
        localStorage.setItem(this.seenStorageKey(pid), JSON.stringify(next));
      } catch {
        /* ignore storage quota errors */
      }
      return next;
    });
  }

  protected hasUnseenReview(s: Space): boolean {
    if (this.view() === "space" && this.current() === s.space_id) return false;
    if (!s.last_agent_at) return false;
    const agentMs = Date.parse(s.last_agent_at);
    if (!Number.isFinite(agentMs)) return false;
    const lastSeen = this.seenAt()[s.space_id] ?? 0;
    return agentMs > lastSeen + 500;
  }

  constructor() {
    void this.start();
    effect(() => {
      const v = this.view();
      const sp = this.spaces().find((s) => s.space_id === this.current());
      const title =
        v === "space" && sp
          ? `${sp.name} · Conclave`
          : v === "task"
            ? "Task details · Conclave"
            : v === "inbox"
              ? "Inbox · Conclave"
              : v === "skills"
                ? "Skills & prompts · Conclave"
                : v === "compliance"
                  ? "Compliance · Conclave"
                  : v === "admin"
                    ? "Admin · Conclave"
                    : v === "new-room"
                      ? "Start a space · Conclave"
                      : "Conclave";
      document.title = title;
    });
    effect((onCleanup) => {
      if (!this.me()) return;
      const poll = () => {
        const ep = getCacheEpoch();
        void api
          .approvals()
          .then((a) => {
            if (ep === getCacheEpoch()) this.pendingCount.set(a.length);
          })
          .catch(() => undefined);
        void api
          .spaces()
          .then((s) => {
            if (ep === getCacheEpoch()) this.spaces.set(s);
          })
          .catch(() => undefined);
      };
      poll();
      const id = setInterval(poll, 5000);
      onCleanup(() => {
        clearInterval(id);
        clearTimeout(this.prefetchTimer);
      });
    });
    effect(() => {
      const open = this.mobileNavOpen();
      if (open) {
        if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
          this.lastFocusedBeforeNav = document.activeElement;
        }
        queueMicrotask(() => {
          const el = this.navEl()?.nativeElement;
          if (!el) return;
          el.focus({ preventScroll: true });
        });
      } else if (this.lastFocusedBeforeNav) {
        const prev = this.lastFocusedBeforeNav;
        this.lastFocusedBeforeNav = null;
        if (prev.isConnected) prev.focus({ preventScroll: true });
      }
    });
  }

  protected onWindowResize() {
    if (this.mobileNavOpen() && typeof window !== "undefined" && window.innerWidth > 740) {
      this.mobileNavOpen.set(false);
    }
  }

  protected reloadApp() {
    location.reload();
  }

  protected handleAuthExpired() {
    // HIGH-1: Keep the workspace and any open Office editor mounted behind a re-auth overlay so unsaved edits
    // are NEVER silently destroyed on token expiry!
    if (this.reauthOverlay()) return;
    this.signInError.set(
      "Your session expired or your entitlements changed. Sign in again to keep working without losing unsaved edits.",
    );
    this.reauthOverlay.set(true);
    void api
      .authConfig()
      .then((c) => this.authMode.set(c.mode))
      .catch(() => undefined);
  }

  protected async completeReauth() {
    this.signInError.set(undefined);
    try {
      const person = await api.me();
      const prevPid = this.me()?.principal_id;
      if (prevPid && person.principal_id !== prevPid) {
        if (!this.canLeaveActiveView()) {
          // Clear the mismatched token so the user isn't stuck sending another person's token.
          setBearerToken(null);
          this.signInError.set(
            `Signed in as ${person.display_name}, which differs from ${prevPid}. Save or discard your unsaved edits first, or sign in as ${prevPid}.`,
          );
          return;
        }
        // B1: Clear all previous-user workspace state BEFORE starting the new user's session so
        // the previous person's private space, draft, or open Office document can NEVER carry over!
        this.reauthOverlay.set(false);
        this.current.set(undefined);
        this.spaces.set([]);
        this.archivedPersonal.set([]);
        this.activeTaskId.set(undefined);
        this.routeArtifactId.set(undefined);
        this.renamingSpaceId.set(undefined);
        this.navError.set(undefined);
        this.commitRoute({ view: "root" }, true);
        await this.start();
        return;
      }
      this.me.set(person);
      if (person.auth_mode) this.authMode.set(person.auth_mode);
      this.hasBearerToken.set(Boolean(bearerToken()));
      this.reauthOverlay.set(false);
      this.spaceView()?.reconnectLive();
      void this.refresh().catch(() => undefined);
    } catch (err) {
      this.signInError.set(
        err instanceof ApiError && err.message
          ? err.message
          : "Sign-in was rejected. Please try again with a valid session or token.",
      );
    }
  }

  protected async start() {
    this.signInError.set(undefined);
    try {
      const prevOwner = this.me()?.principal_id;
      const person = await api.me();
      // B1 defense-in-depth: never carry `current()` or spaces across a principal switch.
      if (prevOwner && prevOwner !== person.principal_id) {
        this.current.set(undefined);
        this.spaces.set([]);
        this.archivedPersonal.set([]);
        this.activeTaskId.set(undefined);
      }
      setCacheOwner(person.principal_id);
      this.seenAt.set(this.loadSeenMap(person.principal_id));
      this.me.set(person);
      if (person.auth_mode) this.authMode.set(person.auth_mode);
      this.devSignIn.set(Boolean(signedInAs()));
      this.hasBearerToken.set(Boolean(bearerToken()));
      this.showArchived.set(false);
      this.archivedPersonal.set([]);
      const s = await this.refresh();
      const initialRoute = parseRoute(window.location.pathname);
      this.applyRoute(initialRoute, s, true);
    } catch (err) {
      const cfg = await api.authConfig().catch(() => ({ mode: "dev" as const }));
      this.authMode.set(cfg.mode);
      if (bearerToken() && err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        this.signInError.set(err.message || "Token was rejected.");
        if (err.status === 401) setBearerToken(null);
      } else if (cfg.mode !== "dev" && err instanceof ApiError && err.status === 403) {
        this.signInError.set(err.message);
      }
      this.hasBearerToken.set(Boolean(bearerToken()));
      this.me.set(null);
    }
  }

  private async refresh(): Promise<Space[]> {
    const ep = getCacheEpoch();
    const s = await api.spaces();
    if (ep === getCacheEpoch()) this.spaces.set(s);
    if (this.showArchived()) void this.refreshArchived();
    return s;
  }

  private async refreshArchived(): Promise<void> {
    const ep = getCacheEpoch();
    try {
      const all = await api.spaces(true);
      if (ep !== getCacheEpoch()) return;
      this.archivedPersonal.set(all.filter((s) => s.kind === "personal" && Boolean(s.archived_at)));
    } catch {
      /* keep previous archived list */
    }
  }

  protected toggleArchived() {
    const next = !this.showArchived();
    this.showArchived.set(next);
    if (next) void this.refreshArchived();
  }

  protected async restoreSession(p: Space) {
    if (!this.canLeaveActiveView()) return;
    this.navError.set(undefined);
    try {
      await api.updateSpace(p.space_id, { archived: false });
      invalidateSpaceCache(p.space_id);
      await this.refresh();
      this.selectSpace(p.space_id);
    } catch (err) {
      this.navError.set((err as Error).message);
    }
  }

  protected async createPersonalSession() {
    if (this.creatingPersonal() || !this.canLeaveActiveView()) return;
    this.creatingPersonal.set(true);
    this.navError.set(undefined);
    try {
      const created = await api.newPersonalSession("New session");
      const entry: Space = {
        ...created,
        member: true,
        activity_state: created.activity_state ?? "idle",
      };
      this.spaces.update((list) => [entry, ...list.filter((s) => s.space_id !== entry.space_id)]);
      this.selectSpace(entry.space_id);
      void this.refresh();
    } catch (err) {
      this.navError.set((err as Error).message);
    } finally {
      this.creatingPersonal.set(false);
    }
  }

  protected startSessionRename(p: Space) {
    this.renameCancelled = false;
    this.renameOriginal = p.name;
    this.renamingSpaceId.set(p.space_id);
    this.renameText.set(p.name);
    setTimeout(() => {
      const el = this.sessionRenameInput()?.nativeElement;
      el?.focus();
      el?.select();
    });
  }

  protected cancelSessionRename() {
    this.renameCancelled = true;
    this.renamingSpaceId.set(undefined);
  }

  protected commitSessionRenameOnBlur(spaceId: string) {
    if (this.renameCancelled || this.renamingSpaceId() !== spaceId) {
      this.renameCancelled = false;
      return;
    }
    const next = this.renameText().trim();
    this.renamingSpaceId.set(undefined);
    if (!next || next === this.renameOriginal) return;
    void this.persistSessionRename(spaceId, next);
  }

  protected async saveSessionRename(e: Event, spaceId: string) {
    e.preventDefault();
    this.renameCancelled = true;
    const next = this.renameText().trim();
    this.renamingSpaceId.set(undefined);
    if (!next || next === this.renameOriginal) return;
    await this.persistSessionRename(spaceId, next);
  }

  private async persistSessionRename(spaceId: string, next: string) {
    try {
      await api.updateSpace(spaceId, { name: next });
      invalidateSpaceCache(spaceId);
      await this.refresh();
    } catch (err) {
      this.navError.set((err as Error).message);
    }
  }

  protected async archiveSession(p: Space) {
    if (this.personalSessions().length <= 1) return;
    if (this.current() === p.space_id && !this.canLeaveActiveView()) return;
    if (
      !window.confirm(
        `Archive "${p.name}"? Any running tasks in this session will be cancelled. You can restore it later from Archived sessions.`,
      )
    ) {
      return;
    }
    this.navError.set(undefined);
    try {
      await api.updateSpace(p.space_id, { archived: true });
      invalidateSpaceCache(p.space_id);
      const s = await this.refresh();
      if (this.current() === p.space_id) {
        const next = s.find((x) => x.kind === "personal")?.space_id;
        this.current.set(next);
        this.routeArtifactId.set(undefined);
        if (next) {
          this.markSpaceSeen(next);
          this.commitRoute({ view: "space", spaceId: next }, true);
        }
      }
    } catch (err) {
      this.navError.set((err as Error).message);
    }
  }

  private commitRoute(route: AppRoute, replace = false) {
    const nextPath = routePath(route);
    this.lastCommittedUrl = nextPath;
    if (window.location.pathname === nextPath) {
      if (replace && !window.history.state?.fromApp) {
        window.history.replaceState({ fromApp: true }, "", nextPath);
      }
      return;
    }
    if (replace) {
      window.history.replaceState({ fromApp: true }, "", nextPath);
    } else {
      window.history.pushState({ fromApp: true }, "", nextPath);
    }
  }

  private applyRoute(route: AppRoute, spacesList?: Space[], replaceInitial = false) {
    const list = spacesList ?? this.spaces();
    const fallbackPersonal =
      this.current() && list.some((s) => s.space_id === this.current() && s.member)
        ? this.current()
        : list.find((s) => s.kind === "personal")?.space_id ??
          list.find((s) => s.member)?.space_id;
    this.mobileNavOpen.set(false);
    this.navError.set(undefined);

    if (route.view === "task") {
      if (!this.current() && fallbackPersonal) this.current.set(fallbackPersonal);
      this.routeArtifactId.set(undefined);
      this.activeTaskId.set(route.taskId);
      this.view.set("task");
      this.commitRoute(route, replaceInitial);
      return;
    }
    if (route.view === "inbox") {
      if (!this.current() && fallbackPersonal) this.current.set(fallbackPersonal);
      this.routeArtifactId.set(undefined);
      this.view.set("inbox");
      this.commitRoute(route, replaceInitial);
      return;
    }
    if (route.view === "skills") {
      if (!this.current() && fallbackPersonal) this.current.set(fallbackPersonal);
      this.routeArtifactId.set(undefined);
      this.view.set("skills");
      this.commitRoute(route, replaceInitial);
      return;
    }
    if (route.view === "compliance") {
      if (!this.current() && fallbackPersonal) this.current.set(fallbackPersonal);
      this.routeArtifactId.set(undefined);
      this.view.set("compliance");
      this.commitRoute(route, replaceInitial);
      return;
    }
    if (route.view === "admin") {
      if (!this.current() && fallbackPersonal) this.current.set(fallbackPersonal);
      this.routeArtifactId.set(undefined);
      if (this.hasAdminRole()) {
        this.adminTab.set(route.tab);
        this.view.set("admin");
        this.commitRoute(route, replaceInitial);
        return;
      }
      if (fallbackPersonal) {
        this.current.set(fallbackPersonal);
        this.markSpaceSeen(fallbackPersonal);
        this.view.set("space");
        this.commitRoute({ view: "space", spaceId: fallbackPersonal }, true);
      }
      return;
    }
    if (route.view === "new-room") {
      if (!this.current() && fallbackPersonal) this.current.set(fallbackPersonal);
      this.routeArtifactId.set(undefined);
      this.view.set("new-room");
      this.commitRoute(route, replaceInitial);
      return;
    }
    if (route.view === "space") {
      const memberSpace = list.find((s) => s.space_id === route.spaceId && s.member);
      const targetId = memberSpace ? route.spaceId : fallbackPersonal;
      if (targetId) {
        this.current.set(targetId);
        this.markSpaceSeen(targetId);
        const artId = memberSpace ? route.artifactId : undefined;
        this.routeArtifactId.set(artId);
        this.view.set("space");
        this.commitRoute(
          { view: "space", spaceId: targetId, artifactId: artId },
          replaceInitial || !memberSpace,
        );
      } else {
        this.view.set("space");
      }
      return;
    }
    // Root "/": replace with user's personal workspace so browser Back never loops on "/".
    if (fallbackPersonal) {
      this.current.set(fallbackPersonal);
      this.markSpaceSeen(fallbackPersonal);
      this.routeArtifactId.set(undefined);
      this.view.set("space");
      this.commitRoute({ view: "space", spaceId: fallbackPersonal }, true);
    } else {
      this.view.set("space");
    }
  }

  protected onPopState() {
    if (!this.me()) return;
    const nextPath = window.location.pathname;
    if (nextPath === this.lastCommittedUrl) return;
    const parsed = parseRoute(nextPath);
    const sameSpaceSameArtifact =
      this.view() === "space" &&
      parsed.view === "space" &&
      parsed.spaceId === this.current() &&
      parsed.artifactId === this.routeArtifactId();
    if (!sameSpaceSameArtifact && !this.canLeaveActiveView()) {
      window.history.pushState({ fromApp: true }, "", this.lastCommittedUrl);
      return;
    }
    this.lastCommittedUrl = nextPath;
    this.applyRoute(parsed);
  }

  protected onSpaceArtifactChange(artifactId: string | undefined) {
    const sid = this.current();
    if (!sid || this.view() !== "space") return;
    if (this.routeArtifactId() === artifactId) return;
    this.routeArtifactId.set(artifactId);
    this.commitRoute({ view: "space", spaceId: sid, artifactId });
  }

  protected onAdminTabChange(tab: AdminTab) {
    this.adminTab.set(tab);
    if (this.view() === "admin") {
      this.commitRoute({ view: "admin", tab });
    }
  }

  private canLeaveActiveView(): boolean {
    return this.spaceView()?.confirmDiscardIfDirty() ?? true;
  }

  protected openCurrentSpace() {
    this.mobileNavOpen.set(false);
    if (this.view() === "space") return;
    const id = this.current() ?? this.personalSessions()[0]?.space_id;
    if (id) {
      this.selectSpace(id);
    } else {
      this.view.set("space");
    }
  }

  protected selectSpace(id: string) {
    if (this.view() === "space" && this.current() === id && !this.routeArtifactId()) {
      this.markSpaceSeen(id);
      this.mobileNavOpen.set(false);
      return;
    }
    if (!this.canLeaveActiveView()) return;
    const prev = this.current();
    if (this.view() === "space" && prev) {
      this.markSpaceSeen(prev);
    }
    this.navError.set(undefined);
    this.current.set(id);
    this.routeArtifactId.set(undefined);
    this.markSpaceSeen(id);
    this.view.set("space");
    this.mobileNavOpen.set(false);
    this.commitRoute({ view: "space", spaceId: id });
  }

  protected openInbox() {
    if (this.view() === "inbox") {
      this.mobileNavOpen.set(false);
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.routeArtifactId.set(undefined);
    this.view.set("inbox");
    this.mobileNavOpen.set(false);
    this.commitRoute({ view: "inbox" });
  }

  protected openSkills() {
    if (this.view() === "skills") {
      this.mobileNavOpen.set(false);
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.routeArtifactId.set(undefined);
    this.view.set("skills");
    this.mobileNavOpen.set(false);
    this.commitRoute({ view: "skills" });
  }

  protected openCompliance() {
    if (this.view() === "compliance") {
      this.mobileNavOpen.set(false);
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.routeArtifactId.set(undefined);
    this.view.set("compliance");
    this.mobileNavOpen.set(false);
    this.commitRoute({ view: "compliance" });
  }

  protected openAdmin() {
    if (this.view() === "admin") {
      this.mobileNavOpen.set(false);
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.routeArtifactId.set(undefined);
    this.view.set("admin");
    this.mobileNavOpen.set(false);
    this.commitRoute({ view: "admin", tab: this.adminTab() });
  }

  protected refreshSpaces() {
    if (this.view() === "space" && this.current()) {
      this.markSpaceSeen(this.current()!);
    }
    void this.refresh();
  }

  protected openNewRoom() {
    if (this.view() === "new-room") {
      this.mobileNavOpen.set(false);
      return;
    }
    if (!this.canLeaveActiveView()) return;
    this.routeArtifactId.set(undefined);
    this.view.set("new-room");
    this.mobileNavOpen.set(false);
    this.commitRoute({ view: "new-room" });
  }

  protected closeNewRoom() {
    if (window.history.state?.fromApp && window.history.length > 1) {
      window.history.back();
      return;
    }
    const id = this.current() ?? this.personalSessions()[0]?.space_id;
    if (id) this.selectSpace(id);
    else this.view.set("space");
  }

  protected openTask(taskId: string) {
    if (!this.canLeaveActiveView()) return;
    this.routeArtifactId.set(undefined);
    this.activeTaskId.set(taskId);
    this.view.set("task");
    this.mobileNavOpen.set(false);
    this.commitRoute({ view: "task", taskId });
  }

  protected closeTask() {
    if (window.history.state?.fromApp && window.history.length > 1) {
      window.history.back();
      return;
    }
    this.activeTaskId.set(undefined);
    const id = this.current() ?? this.personalSessions()[0]?.space_id;
    if (id) this.selectSpace(id);
    else this.view.set("space");
  }

  protected async join(id: string) {
    if (!this.canLeaveActiveView()) return;
    this.navError.set(undefined);
    try {
      await api.join(id);
      await this.refresh();
      this.current.set(id);
      this.routeArtifactId.set(undefined);
      this.view.set("space");
      this.mobileNavOpen.set(false);
      this.commitRoute({ view: "space", spaceId: id });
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
    this.routeArtifactId.set(undefined);
    this.view.set("space");
    this.mobileNavOpen.set(false);
    if (pid) this.commitRoute({ view: "space", spaceId: pid }, true);
  }

  protected switchUser() {
    if (!this.canLeaveActiveView()) return;
    cancelTimeoutSafe(this.prefetchTimer);
    signInAs(null);
    setBearerToken(null);
    this.hasBearerToken.set(false);
    this.current.set(undefined);
    this.routeArtifactId.set(undefined);
    this.activeTaskId.set(undefined);
    this.spaces.set([]);
    this.archivedPersonal.set([]);
    this.commitRoute({ view: "root" }, true);
    this.me.set(null);
  }

  protected signOutBearer() {
    if (!this.canLeaveActiveView()) return;
    cancelTimeoutSafe(this.prefetchTimer);
    setBearerToken(null);
    this.hasBearerToken.set(false);
    this.current.set(undefined);
    this.routeArtifactId.set(undefined);
    this.activeTaskId.set(undefined);
    this.spaces.set([]);
    this.archivedPersonal.set([]);
    this.commitRoute({ view: "root" }, true);
    this.me.set(null);
  }
}

function cancelTimeoutSafe(t: ReturnType<typeof setTimeout> | undefined) {
  if (t !== undefined) clearTimeout(t);
}
