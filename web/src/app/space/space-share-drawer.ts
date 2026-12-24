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

import { api, ApiError, type Message, type Space } from "../api";

@Component({
  selector: "conclave-share-drawer",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: "display: contents" },
  template: `
    <aside class="drawer" role="dialog" aria-label="Share to a room">
      <div style="display: flex; justify-content: space-between; align-items: center">
        <h2 style="margin: 0; font-size: 17px; font-weight: 600">Share to a room</h2>
        <button class="btn small" type="button" aria-label="Close" (click)="closed.emit()">×</button>
      </div>
      <fieldset style="border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px">
        <legend class="lbl" style="margin-bottom: 8px">Choose where it goes</legend>
        @for (sp of shareTargets(); track sp.space_id) {
          <label class="opt" [class.selected]="shareTargetId() === sp.space_id">
            <input type="radio" name="shareTarget" [checked]="shareTargetId() === sp.space_id"
              (change)="shareTargetId.set(sp.space_id); shareBlocked.set(undefined); shareDone.set(false)" />
            {{ sp.kind === "division" ? "# " + sp.name : sp.name }}
          </label>
        } @empty {
          <div class="empty">Join or start a room to share into.</div>
        }
      </fieldset>

      @if (shareBlocked(); as blk) {
        <div class="alert-box" role="alert">
          <div style="font-weight: 600; font-size: 14px">Can't share this to {{ targetName() }}</div>
          <div style="font-size: 14px; margin-top: 6px; line-height: 1.5">{{ blk.reason }}</div>
        </div>
        @if (blk.prompt) {
          <div style="padding: 14px 16px; border-radius: 10px; background: var(--bg); font-size: 14px; line-height: 1.5">
            <div style="font-weight: 600">Ask in the room instead</div>
            <div style="margin-top: 6px; color: var(--soft)">
              Your question runs again with the room's agents, using only data everyone there can access. The answer may be narrower.
            </div>
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 8px">
            <button class="btn primary" type="button" (click)="askInTargetRoom(blk.prompt)">Ask in {{ targetName() }}</button>
            <button class="btn" type="button" (click)="openReleaseForm()">Request compliance release</button>
          </div>
        } @else {
          <button class="btn" type="button" (click)="openReleaseForm()">Request compliance release</button>
        }
        @if (releaseOpen()) {
          <form style="display: flex; flex-direction: column; gap: 10px; padding-top: 8px; border-top: 1px solid var(--line)"
            (submit)="submitRelease($event)">
            <label class="field">
              Redacted draft (remove restricted specifics)
              <textarea rows="4" class="field-area"
                [value]="releaseDraft()" (input)="releaseDraft.set($any($event.target).value)"></textarea>
            </label>
            <label class="field">
              Justification for Compliance
              <input [value]="releaseJust()" (input)="releaseJust.set($any($event.target).value)" placeholder="e.g. Anonymized aggregate for committee" />
            </label>
            @if (releaseStatus()) {
              <div class="safe-note" style="margin: 0">{{ releaseStatus() }}</div>
            }
            @if (releaseError()) {
              <div class="alert-box">{{ releaseError() }}</div>
            }
            <button class="btn primary small" type="submit" [disabled]="!releaseDraft().trim() || !releaseJust().trim()">
              Submit to Compliance
            </button>
          </form>
        }
      } @else if (shareDone()) {
        <div class="safe-note">Shared to {{ targetName() }}.</div>
        <div style="display: flex; gap: 8px">
          <button class="btn primary" type="button" (click)="openSpace.emit(shareTargetId()!); closed.emit()">Open {{ targetName() }}</button>
          <button class="btn" type="button" (click)="closed.emit()">Done</button>
        </div>
      } @else {
        <div style="display: flex; gap: 8px">
          <button class="btn primary" type="button" [disabled]="!shareTargetId() || shareBusy()" (click)="submitShare()">Share</button>
          <button class="btn" type="button" (click)="closed.emit()">Cancel</button>
        </div>
      }
      <p class="lbl" style="margin: 4px 0 0; line-height: 1.5">
        A blocked share never names the person or the source, so it reveals nothing about anyone's access.
      </p>
    </aside>
  `,
})
export class SpaceShareDrawerComponent {
  readonly message = input.required<Message>();
  readonly spaceId = input.required<string>();
  readonly allSpaces = input<Space[]>([]);
  readonly closed = output<void>();
  readonly openSpace = output<string>();

  protected readonly shareTargetId = signal<string | undefined>(undefined);
  protected readonly shareBusy = signal(false);
  protected readonly shareBlocked = signal<{ reason: string; prompt?: string } | undefined>(undefined);
  protected readonly shareDone = signal(false);
  protected readonly releaseOpen = signal(false);
  protected readonly releaseDraft = signal("");
  protected readonly releaseJust = signal("");
  protected readonly releaseStatus = signal<string | undefined>(undefined);
  protected readonly releaseError = signal<string | undefined>(undefined);

  protected readonly shareTargets = computed(() =>
    this.allSpaces().filter(
      (sp) => sp.member && sp.kind !== "personal" && sp.space_id !== this.spaceId(),
    ),
  );
  protected readonly targetName = computed(() => {
    const sp = this.shareTargets().find((x) => x.space_id === this.shareTargetId());
    return sp ? (sp.kind === "division" ? `# ${sp.name}` : sp.name) : "that room";
  });

  constructor() {
    // HIGH-1: Track ONLY message_id (never shareTargets/allSpaces) so 5s background space polling
    // never resets the user's chosen target room, compliance release draft, or "Shared to..." state!
    effect(() => {
      this.message().message_id;
      untracked(() => {
        const firstTarget = this.shareTargets()[0]?.space_id;
        this.shareBlocked.set(undefined);
        this.shareDone.set(false);
        this.releaseOpen.set(false);
        this.releaseDraft.set("");
        this.releaseJust.set("");
        this.releaseStatus.set(undefined);
        this.releaseError.set(undefined);
        this.shareTargetId.set(firstTarget);
      });
    });
    // If allSpaces arrives slightly after mount (when shareTargetId is still unset), seed the first target without overriding a user pick.
    effect(() => {
      const targets = this.shareTargets();
      untracked(() => {
        if (!this.shareTargetId() && targets.length) {
          this.shareTargetId.set(targets[0]!.space_id);
        }
      });
    });
  }

  protected openReleaseForm() {
    this.releaseOpen.set(true);
    // Start blank so users actively author a redacted/aggregated summary rather than copying restricted text verbatim.
    this.releaseDraft.set("");
    this.releaseStatus.set(undefined);
    this.releaseError.set(undefined);
  }

  protected async submitRelease(e: Event) {
    e.preventDefault();
    const target = this.shareTargetId();
    if (!target) return;
    this.releaseStatus.set(undefined);
    this.releaseError.set(undefined);
    try {
      await api.requestRelease(
        this.message().message_id,
        target,
        this.releaseDraft().trim(),
        this.releaseJust().trim(),
      );
      this.releaseStatus.set("Submitted to Compliance for review.");
      this.releaseJust.set("");
    } catch (err) {
      this.releaseError.set((err as Error).message);
    }
  }

  protected async submitShare() {
    const target = this.shareTargetId();
    if (!target) return;
    this.shareBusy.set(true);
    this.shareBlocked.set(undefined);
    try {
      await api.shareMessage(this.message().message_id, target);
      this.shareDone.set(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        const reason =
          err.detail?.reason ??
          "Not everyone in this room can access everything this answer used.";
        const prompt = err.detail?.prompt ?? undefined;
        this.shareBlocked.set({ reason, prompt });
      } else {
        this.shareBlocked.set({ reason: (err as Error).message });
      }
    } finally {
      this.shareBusy.set(false);
    }
  }

  protected async askInTargetRoom(prompt: string) {
    const target = this.shareTargetId();
    if (!target) return;
    try {
      await api.startRun(target, prompt);
      this.closed.emit();
      this.openSpace.emit(target);
    } catch (err) {
      this.shareBlocked.set({
        reason: (err as Error).message || "Could not start task in target room.",
        prompt,
      });
    }
  }
}
