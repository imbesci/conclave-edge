import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from "@angular/core";

import {
  formatModelShortName,
  loadRecentCustomModels,
  rememberCustomModel,
  THINKING_LABELS,
  type ModelOption,
  type ModelsCatalog,
  type ThinkingLevel,
} from "../api";
import { HlmButtonDirective } from "../hlm";
import { IconComponent } from "../ui";

const OPENROUTER_ID_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._:/+-]{1,180}$/;

const THINKING_HINTS: Record<ThinkingLevel, string> = {
  off: "No extended reasoning · fastest",
  minimal: "Brief check before answering",
  low: "Light reasoning",
  medium: "Balanced speed & depth",
  high: "Thorough multi-step reasoning",
  xhigh: "Deep reasoning effort",
  max: "Maximum reasoning budget",
};

@Component({
  selector: "conclave-model-popover",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HlmButtonDirective, IconComponent],
  styles: [`
    .model-popover {
      position: absolute;
      left: 0;
      bottom: calc(100% + 6px);
      z-index: 45;
      width: min(310px, calc(100vw - 24px));
      background: var(--card);
      border: 1px solid var(--line-strong);
      border-radius: 10px;
      box-shadow: var(--shadow-lg);
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .model-popover.think-popover { width: min(240px, calc(100vw - 24px)); }
    .model-pop-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 3px 6px 4px;
      font-size: 11px;
      font-weight: 600;
      color: var(--muted-text);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .model-filter {
      height: 28px;
      border: 1px solid var(--line);
      border-radius: 6px;
      padding: 0 8px;
      font: inherit;
      font-size: 12px;
      background: var(--bg);
      color: var(--text);
      outline: none;
    }
    .model-filter:focus { border-color: var(--ring); }
    .model-list {
      max-height: min(260px, 42dvh);
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }
    .model-group-lbl {
      padding: 6px 8px 2px;
      font-size: 10.5px;
      font-weight: 600;
      color: var(--muted-text);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .model-opt {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: var(--text);
      font: inherit;
      font-size: 12.5px;
      text-align: left;
      cursor: pointer;
    }
    .model-opt:hover { background: var(--surface-subtle); }
    .model-opt.active { background: var(--accent-bg); color: var(--accent-ink); }
    .model-opt-main { display: flex; align-items: center; gap: 6px; min-width: 0; flex-wrap: wrap; }
    .model-opt-name { font-weight: 520; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .model-opt-sub { font-size: 11px; color: var(--muted-text); }
    .model-opt-chip { font-size: 10px; padding: 1px 5px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted-text); }
    .model-custom-box { border-top: 1px solid var(--line); padding-top: 6px; margin-top: 2px; }
    .model-recent-row { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 5px; }
    .model-recent-chip {
      border: 1px solid var(--line);
      background: var(--surface-subtle);
      color: var(--soft);
      border-radius: 6px;
      padding: 2px 6px;
      font: inherit;
      font-family: var(--font-mono);
      font-size: 10.5px;
      cursor: pointer;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .model-recent-chip.active { border-color: var(--accent-line); color: var(--accent-ink); }
    .model-custom-row { display: flex; gap: 5px; align-items: center; }
    .model-custom-in {
      flex: 1;
      min-width: 0;
      height: 28px;
      border: 1px solid var(--line-strong);
      border-radius: 6px;
      padding: 0 8px;
      font: inherit;
      font-family: var(--font-mono);
      font-size: 11.5px;
      background: var(--bg);
      color: var(--text);
      outline: none;
    }
    .model-custom-in:focus { border-color: var(--ring); }
    @media (max-width: 760px) {
      .model-popover {
        position: fixed;
        left: 10px;
        right: 10px;
        bottom: max(68px, calc(env(safe-area-inset-bottom) + 64px));
        width: auto;
      }
    }
  `],
  template: `
    @if (mode() === "thinking") {
      <div class="model-popover think-popover" role="listbox" aria-label="Thinking level">
        <div class="model-pop-head"><span>Thinking level</span></div>
        <div class="model-list">
          <button type="button" class="model-opt" role="option"
            [class.active]="!selectedThinking()" [attr.aria-selected]="!selectedThinking()"
            (click)="pickedThinking.emit(null)">
            <span class="model-opt-main">
              <span class="model-opt-name">Auto</span>
              <span class="model-opt-sub">Model default</span>
            </span>
            @if (!selectedThinking()) {
              <conclave-icon name="check" color="var(--brand-accent)" [size]="12" />
            }
          </button>
          @for (lvl of thinkingLevels(); track lvl) {
            <button type="button" class="model-opt" role="option"
              [class.active]="selectedThinking() === lvl"
              [attr.aria-selected]="selectedThinking() === lvl"
              (click)="pickedThinking.emit(lvl)">
              <span class="model-opt-main">
                <span class="model-opt-name">{{ thinkingLabels[lvl] }}</span>
                <span class="model-opt-sub">{{ thinkingHints[lvl] }}</span>
              </span>
              @if (selectedThinking() === lvl) {
                <conclave-icon name="check" color="var(--brand-accent)" [size]="12" />
              }
            </button>
          }
        </div>
      </div>
    } @else {
      <div class="model-popover" role="listbox" aria-label="Models">
        <div class="model-pop-head">
          <span>Model for this thread</span>
          <span class="lbl">{{ catalog().provider === "openrouter" ? "OpenRouter" : (catalog().provider === "bedrock" ? "Bedrock" : "Demo") }}</span>
        </div>
        @if (catalog().models.length > 6) {
          <input class="model-filter" type="text" [value]="filter()"
            (input)="filter.set($any($event.target).value)"
            placeholder="Filter models…" aria-label="Filter models" />
        }
        <div class="model-list">
          <button type="button" class="model-opt" role="option"
            [class.active]="!selectedModelId()" [attr.aria-selected]="!selectedModelId()"
            (click)="picked.emit(null)">
            <span class="model-opt-main">
              <span class="model-opt-name">Default</span>
              <span class="model-opt-sub">{{ defaultModelName() }}</span>
            </span>
            @if (!selectedModelId()) {
              <conclave-icon name="check" color="var(--brand-accent)" [size]="12" />
            }
          </button>
          @for (grp of groupedModels(); track grp.group) {
            <div class="model-group-lbl">{{ grp.group }}</div>
            @for (m of grp.items; track m.id) {
              <button type="button" class="model-opt" role="option"
                [class.active]="selectedModelId() === m.id"
                [attr.aria-selected]="selectedModelId() === m.id"
                (click)="picked.emit(m.id)">
                <span class="model-opt-main">
                  <span class="model-opt-name">{{ m.name }}</span>
                  @if (m.reasoning) {
                    <span class="model-opt-chip">Thinking</span>
                  }
                </span>
                @if (selectedModelId() === m.id) {
                  <conclave-icon name="check" color="var(--brand-accent)" [size]="12" />
                }
              </button>
            }
          }
        </div>
        @if (catalog().allow_custom) {
          <div class="model-custom-box">
            @if (recentCustom().length) {
              <div class="model-recent-row">
                @for (cid of recentCustom(); track cid) {
                  <button type="button" class="model-recent-chip"
                    [class.active]="selectedModelId() === cid"
                    (click)="picked.emit(cid)">{{ cid }}</button>
                }
              </div>
            }
            <div class="model-custom-row">
              <input class="model-custom-in" type="text" [value]="customDraft()"
                (input)="customDraft.set($any($event.target).value); customError.set(undefined)"
                (keydown.enter)="$event.preventDefault(); applyCustom()"
                placeholder="Custom OpenRouter ID (e.g. openai/gpt-5.4)"
                aria-label="Custom OpenRouter model ID" />
              <button hlmBtn variant="outline" size="sm" type="button" (click)="applyCustom()">Use</button>
            </div>
            @if (customError()) {
              <div class="error" style="font-size: 11px; margin-top: 3px">{{ customError() }}</div>
            }
          </div>
        }
      </div>
    }
  `,
})
export class ModelPickerPopoverComponent {
  readonly mode = input<"model" | "thinking">("model");
  readonly me = input.required<string>();
  readonly catalog = input.required<ModelsCatalog>();
  readonly selectedModelId = input<string | null>(null);
  readonly thinkingLevels = input<ThinkingLevel[]>([]);
  readonly selectedThinking = input<ThinkingLevel | null>(null);
  readonly picked = output<string | null>();
  readonly pickedThinking = output<ThinkingLevel | null>();

  protected readonly thinkingLabels = THINKING_LABELS;
  protected readonly thinkingHints = THINKING_HINTS;

  protected readonly filter = signal("");
  protected readonly customDraft = signal("");
  protected readonly customError = signal<string | undefined>(undefined);
  protected readonly recentCustom = signal<string[]>([]);

  protected readonly defaultModelName = computed(() =>
    formatModelShortName(this.catalog().default_model, this.catalog()),
  );

  protected readonly groupedModels = computed(() => {
    const cat = this.catalog();
    const q = this.filter().trim().toLowerCase();
    const list = q
      ? cat.models.filter(
          (m) =>
            m.name.toLowerCase().includes(q) ||
            m.id.toLowerCase().includes(q) ||
            m.group.toLowerCase().includes(q),
        )
      : cat.models;
    const map = new Map<string, ModelOption[]>();
    for (const m of list) {
      const arr = map.get(m.group) ?? [];
      arr.push(m);
      map.set(m.group, arr);
    }
    return [...map.entries()].map(([group, items]) => ({ group, items }));
  });

  ngOnInit() {
    this.recentCustom.set(loadRecentCustomModels(this.me()));
  }

  protected applyCustom() {
    const raw = this.customDraft().trim();
    if (!raw || !OPENROUTER_ID_RE.test(raw)) {
      this.customError.set('Use OpenRouter format "provider/model", e.g. openai/gpt-5.4');
      return;
    }
    this.recentCustom.set(rememberCustomModel(this.me(), raw));
    this.customDraft.set("");
    this.picked.emit(raw);
  }
}
