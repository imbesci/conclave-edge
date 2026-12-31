import {
  type ModelsCatalog,
  type ThreadModelPref,
  type ThinkingLevel,
  type ModelOption,
  THINKING_LABELS,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import * as Popover from "@radix-ui/react-popover";
import { ChevronDown } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { ModelPickerPanel } from "./ModelPickerPanel";

export type ModelPickerMenuProps = {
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
export function ModelPickerMenu({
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
