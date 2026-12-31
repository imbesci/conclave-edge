import { AGENT_MODES } from "@/lib/agents/agent-modes";
import { cn } from "@/lib/utils";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, type LucideProps } from "lucide-react";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { useComposerDraft } from "./hooks/useComposerDraft";
import { MODE_ICONS } from "./composer-constants";
import type { AgentRole } from "./composer-types";
import { useComposerPopovers } from "./hooks/useComposerPopovers";

type RoleMenuProps = {
  canSandboxPython: boolean;
  isCompact: boolean;
  composerDraft: ReturnType<typeof useComposerDraft>;
  effectiveRole: AgentRole;
  activeMode: string;
  ActiveModeIcon: ForwardRefExoticComponent<Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>>;
  composerPopovers: ReturnType<typeof useComposerPopovers>;
};
export function RoleMenu({
  canSandboxPython,
  isCompact,
  composerDraft,
  effectiveRole,
  activeMode,
  ActiveModeIcon,
  composerPopovers,
}: RoleMenuProps) {
  const { setRole, modeOpen, setModeOpen } = composerDraft;

  const {
    openedByTouchRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
  } = composerPopovers;

  return (
    <Popover.Root open={modeOpen} onOpenChange={handlePopoverOpenChange(setModeOpen)}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn("compact-mode-trigger", (!isCompact || effectiveRole !== "lead") && "is-active")}
          aria-label={`Agent mode: ${activeMode}`}
          title={`Agent mode: ${activeMode}`}
          onPointerDown={(e) => {
            openedByTouchRef.current = e.pointerType === "touch";
          }}
          onKeyDown={() => {
            openedByTouchRef.current = false;
          }}
        >
          <ActiveModeIcon size={13} className="shrink-0" />
          <span>{activeMode}</span>
          <ChevronDown size={11} className="opacity-65 shrink-0" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={12}
          collisionPadding={{ top: 64, bottom: 12, left: 12, right: 12 }}
          aria-label="Choose agent mode"
          className="composer-sheet-pop mode-sheet-pop"
          data-testid="composer-mobile-modes"
          onOpenAutoFocus={handlePopoverOpenAutoFocus}
          onCloseAutoFocus={handlePopoverCloseAutoFocus}
        >
          <div className="composer-sheet-head">Agent mode</div>
          {AGENT_MODES.filter((m) => m.id !== "analyst" || canSandboxPython).map((m) => {
            const Icon = MODE_ICONS[m.id];
            const selected = effectiveRole === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={cn("composer-sheet-item is-mode", selected && "is-on")}
                aria-pressed={selected}
                onClick={() => {
                  setRole(m.id);
                  setModeOpen(false);
                }}
              >
                <Icon size={15} className="shrink-0" />
                <span className="composer-sheet-col">
                  <span className="composer-sheet-lbl">{m.label}</span>
                  <span className="composer-sheet-hint">{m.hint}</span>
                </span>
                {selected && <Check size={14} className="shrink-0" />}
              </button>
            );
          })}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
