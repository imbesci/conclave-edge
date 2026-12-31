import {
  type ModelsCatalog,
  type ThreadModelPref,
  type ThinkingLevel,
  type ModelOption,
  THINKING_LABELS,
  formatModelShortName,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import * as Popover from "@radix-ui/react-popover";
import { Brain, Check } from "lucide-react";
import type { RefObject } from "react";

type ModelPickerPanelProps = {
  catalog: ModelsCatalog;
  pref: ThreadModelPref;
  onChange: (next: ThreadModelPref) => void;
  compact: boolean;
  returnFocusTo: RefObject<HTMLTextAreaElement | null> | undefined;
  thinkingChoices: ThinkingLevel[];
  grouped: [string, ModelOption[]][];
  hadTextareaFocusRef: RefObject<boolean>;
  openedByTouchRef: RefObject<boolean>;
  pickModel: (modelId: string | null) => void;
};

type ModelOptionListProps = {
  catalog: ModelsCatalog;
  pref: ThreadModelPref;
  grouped: [string, ModelOption[]][];
  pickModel: (modelId: string | null) => void;
};

function ModelOptionList({ catalog, pref, grouped, pickModel }: ModelOptionListProps) {
  return (
    <div className="model-pop-list">
      <button
        type="button"
        className={cn("model-pop-item model-opt", !pref.modelId && "is-on")}
        onClick={() => pickModel(null)}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 500 }}>Default</div>
          <div className="lbl truncate">{formatModelShortName(catalog.default_model, catalog)}</div>
        </div>
        {!pref.modelId && <Check size={14} className="text-blue-500 shrink-0" />}
      </button>

      {grouped.map(([groupName, models]) => (
        <div key={groupName} className="model-pop-group">
          <div className="model-pop-glabel">{groupName}</div>
          {models.map((m) => {
            const selected = pref.modelId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={cn("model-pop-item model-opt", selected && "is-on")}
                onClick={() => pickModel(m.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ fontWeight: 500 }}>{m.name}</span>
                    {m.id === catalog.default_model && <span className="model-mini-badge">Default</span>}
                    {m.reasoning && <span className="model-mini-badge">Reasoning</span>}
                  </div>
                  {m.note && <div className="lbl truncate">{m.note}</div>}
                </div>
                {selected && <Check size={14} className="text-blue-500 shrink-0" />}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function ModelPickerPanel({
  catalog,
  pref,
  onChange,
  compact,
  returnFocusTo,
  thinkingChoices,
  grouped,
  hadTextareaFocusRef,
  openedByTouchRef,
  pickModel,
}: ModelPickerPanelProps) {
  return (
    <Popover.Portal>
      <Popover.Content
        align={compact ? "start" : "end"}
        side="top"
        sideOffset={8}
        collisionPadding={10}
        className="model-popover"
        data-testid="conclave-model-popover"
        onOpenAutoFocus={(e) => {
          if (hadTextareaFocusRef.current || openedByTouchRef.current) {
            e.preventDefault();
          }
          openedByTouchRef.current = false;
        }}
        onCloseAutoFocus={(e) => {
          if (hadTextareaFocusRef.current) {
            e.preventDefault();
            hadTextareaFocusRef.current = false;
            returnFocusTo?.current?.focus();
          }
        }}
      >
        <div className="model-pop-head">
          <div style={{ fontWeight: 600, fontSize: 12.5 }}>Thread model ({catalog.provider})</div>
          <div className="lbl">Persists independently for this conversation</div>
        </div>

        {compact && thinkingChoices.length > 0 && (
          <div className="model-pop-think">
            <div className="model-pop-think-head">
              <Brain size={12} />
              <span>Thinking effort</span>
            </div>
            <div className="model-pop-think-pills" role="group" aria-label="Thinking effort">
              <button
                type="button"
                className={cn("model-think-opt", pref.thinkingLevel === null && "is-on")}
                aria-pressed={pref.thinkingLevel === null}
                onClick={() =>
                  onChange({
                    ...pref,
                    provider: catalog.provider,
                    thinkingLevel: null,
                  })
                }
              >
                Auto
              </button>
              {thinkingChoices.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={cn("model-think-opt", pref.thinkingLevel === lvl && "is-on")}
                  aria-pressed={pref.thinkingLevel === lvl}
                  onClick={() =>
                    onChange({
                      ...pref,
                      provider: catalog.provider,
                      thinkingLevel: lvl,
                    })
                  }
                >
                  {THINKING_LABELS[lvl]}
                </button>
              ))}
            </div>
          </div>
        )}

        <ModelOptionList catalog={catalog} pref={pref} grouped={grouped} pickModel={pickModel} />
      </Popover.Content>
    </Popover.Portal>
  );
}
