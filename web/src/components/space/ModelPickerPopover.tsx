import * as Popover from "@radix-ui/react-popover";
import { Brain, Check, ChevronDown } from "lucide-react";
import { type Dispatch, type RefObject, type SetStateAction, useMemo, useRef, useState } from "react";

import {
  formatModelShortName,
  THINKING_LABELS,
  type ModelOption,
  type ModelsCatalog,
  type ThinkingLevel,
  type ThreadModelPref,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type ModelPickerPopoverProps = {
  catalog?: ModelsCatalog;
  pref: ThreadModelPref;
  onChange: (next: ThreadModelPref) => void;
  compact?: boolean;
  returnFocusTo?: React.RefObject<HTMLTextAreaElement | null>;
};

type ModelPickerMenuProps = {
  catalog: ModelsCatalog;
  pref: ThreadModelPref;
  onChange: (next: ThreadModelPref) => void;
  compact: boolean;
  returnFocusTo: RefObject<HTMLTextAreaElement | null> | undefined;
  effectiveLabel: string;
  thinkingChoices: ThinkingLevel[];
  grouped: [string, ModelOption[]][];
  modelOpen: boolean;
  setModelOpen: Dispatch<SetStateAction<boolean>>;
  hadTextareaFocusRef: RefObject<boolean>;
  openedByTouchRef: RefObject<boolean>;
  pickModel: (modelId: string | null) => void;
};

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

function ModelPickerPanel({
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
      </Popover.Content>
    </Popover.Portal>
  );
}

function ModelPickerMenu({
  catalog,
  pref,
  onChange,
  compact,
  returnFocusTo,
  effectiveLabel,
  thinkingChoices,
  grouped,
  modelOpen,
  setModelOpen,
  hadTextareaFocusRef,
  openedByTouchRef,
  pickModel,
}: ModelPickerMenuProps) {
  return (
    <Popover.Root
      open={modelOpen}
      onOpenChange={(next) => {
        if (next) {
          hadTextareaFocusRef.current = Boolean(
            compact && returnFocusTo?.current && document.activeElement === returnFocusTo.current,
          );
        } else {
          openedByTouchRef.current = false;
        }
        setModelOpen(next);
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn("model-trigger", compact && "is-compact")}
          title={`${effectiveLabel} — choose model for this thread`}
          aria-label="Choose model for this thread"
          onPointerDown={(e) => {
            openedByTouchRef.current = e.pointerType === "touch";
          }}
          onKeyDown={() => {
            openedByTouchRef.current = false;
          }}
        >
          <span className="truncate model-trigger-lbl">{effectiveLabel.replace(/^Default · /, "")}</span>
          {compact && thinkingChoices.length > 0 && pref.thinkingLevel && (
            <span
              className="model-think-chip"
              aria-label={`Thinking: ${THINKING_LABELS[pref.thinkingLevel]}`}
            >
              {THINKING_LABELS[pref.thinkingLevel]}
            </span>
          )}
          <ChevronDown size={12} className="opacity-65 shrink-0" />
        </button>
      </Popover.Trigger>

      <ModelPickerPanel
        catalog={catalog}
        pref={pref}
        onChange={onChange}
        compact={compact}
        returnFocusTo={returnFocusTo}
        thinkingChoices={thinkingChoices}
        grouped={grouped}
        hadTextareaFocusRef={hadTextareaFocusRef}
        openedByTouchRef={openedByTouchRef}
        pickModel={pickModel}
      />
    </Popover.Root>
  );
}

export function ModelPickerPopover({
  catalog,
  pref,
  onChange,
  compact = false,
  returnFocusTo,
}: ModelPickerPopoverProps) {
  const effectiveModelId = pref.modelId || catalog?.default_model || "";
  const effectiveLabel = catalog
    ? pref.modelId
      ? formatModelShortName(pref.modelId, catalog)
      : catalog.default_model
        ? `Default · ${formatModelShortName(catalog.default_model, catalog)}`
        : "No model available"
    : "Model";
  const activeModelOption: ModelOption | undefined = useMemo(
    () => catalog?.models.find((m) => m.id === effectiveModelId),
    [catalog, effectiveModelId],
  );
  const thinkingChoices: ThinkingLevel[] = useMemo(() => {
    if (activeModelOption) {
      return activeModelOption.reasoning ? activeModelOption.thinking_levels : [];
    }
    return [];
  }, [activeModelOption]);
  const grouped = useMemo(() => {
    const groups = new Map<string, ModelOption[]>();
    for (const m of catalog?.models ?? []) {
      const g = m.group || "Models";
      const arr = groups.get(g) ?? [];
      arr.push(m);
      groups.set(g, arr);
    }
    return [...groups.entries()];
  }, [catalog]);
  const [modelOpen, setModelOpen] = useState(false);
  const [thinkOpen, setThinkOpen] = useState(false);
  const hadTextareaFocusRef = useRef(false);
  const openedByTouchRef = useRef(false);
  if (!catalog || catalog.provider === "scripted") {
    return null;
  }
  const pickModel = (modelId: string | null) => {
    const nextOption = catalog.models.find((m) => m.id === (modelId || catalog.default_model));
    const keepThinking =
      nextOption?.reasoning && pref.thinkingLevel && nextOption.thinking_levels.includes(pref.thinkingLevel)
        ? pref.thinkingLevel
        : null;
    onChange({
      provider: catalog.provider,
      modelId,
      thinkingLevel: keepThinking,
    });
    setModelOpen(false);
  };
  const pickThinking = (level: ThinkingLevel | null) => {
    onChange({
      ...pref,
      provider: catalog.provider,
      thinkingLevel: level,
    });
    setThinkOpen(false);
  };
  return (
    <div className={cn("model-picker-group", compact && "is-compact")}>
      <ModelPickerMenu
        catalog={catalog}
        pref={pref}
        onChange={onChange}
        compact={compact}
        returnFocusTo={returnFocusTo}
        effectiveLabel={effectiveLabel}
        thinkingChoices={thinkingChoices}
        grouped={grouped}
        modelOpen={modelOpen}
        setModelOpen={setModelOpen}
        hadTextareaFocusRef={hadTextareaFocusRef}
        openedByTouchRef={openedByTouchRef}
        pickModel={pickModel}
      />

      {!compact && thinkingChoices.length > 0 && (
        <Popover.Root open={thinkOpen} onOpenChange={setThinkOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="model-trigger"
              data-short
              title="Configure thinking level for this thread"
              aria-label="Configure thinking level for this thread"
            >
              <Brain size={13} className="shrink-0" />
              <span>{pref.thinkingLevel ? THINKING_LABELS[pref.thinkingLevel] : "Auto"}</span>
              <ChevronDown size={11} className="opacity-65 shrink-0" />
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="end"
              side="top"
              sideOffset={8}
              className="model-popover think-popover"
              style={{ width: 210 }}
            >
              <div className="model-pop-head">
                <div style={{ fontWeight: 600, fontSize: 12.5 }}>Thinking effort</div>
              </div>
              <div className="model-pop-list">
                <button
                  type="button"
                  className={cn("model-pop-item model-opt", pref.thinkingLevel === null && "is-on")}
                  onClick={() => pickThinking(null)}
                >
                  <span>Auto</span>
                  {pref.thinkingLevel === null && <Check size={14} className="text-blue-500 shrink-0" />}
                </button>
                {thinkingChoices.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    className={cn("model-pop-item model-opt", pref.thinkingLevel === lvl && "is-on")}
                    onClick={() => pickThinking(lvl)}
                  >
                    <span>{THINKING_LABELS[lvl]}</span>
                    {pref.thinkingLevel === lvl && <Check size={14} className="text-blue-500 shrink-0" />}
                  </button>
                ))}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  );
}
