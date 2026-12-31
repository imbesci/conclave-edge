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
import { ModelPickerMenu } from "./ModelPickerMenu";

type ModelPickerPopoverProps = {
  catalog?: ModelsCatalog;
  pref: ThreadModelPref;
  onChange: (next: ThreadModelPref) => void;
  compact?: boolean;
  returnFocusTo?: React.RefObject<HTMLTextAreaElement | null>;
};

type ModelPickerGroupProps = {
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
  thinkOpen: boolean;
  setThinkOpen: Dispatch<SetStateAction<boolean>>;
  hadTextareaFocusRef: RefObject<boolean>;
  openedByTouchRef: RefObject<boolean>;
  pickModel: (modelId: string | null) => void;
  pickThinking: (level: ThinkingLevel | null) => void;
};

function ModelPickerGroup({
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
  thinkOpen,
  setThinkOpen,
  hadTextareaFocusRef,
  openedByTouchRef,
  pickModel,
  pickThinking,
}: ModelPickerGroupProps) {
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
    <ModelPickerGroup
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
      thinkOpen={thinkOpen}
      setThinkOpen={setThinkOpen}
      hadTextareaFocusRef={hadTextareaFocusRef}
      openedByTouchRef={openedByTouchRef}
      pickModel={pickModel}
      pickThinking={pickThinking}
    />
  );
}
