import type { FileSource } from "@/lib/files/file-sources";
import { cn } from "@/lib/utils";
import * as Popover from "@radix-ui/react-popover";
import { Paperclip, Wand2, Cloud, Plus, ShieldCheck } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { useComposerPopovers } from "./hooks/useComposerPopovers";

type AttachMenuTriggerProps = {
  autoVerifyOn: boolean;
  checkAnswer: boolean;
  toolsOpen: boolean;
  willAskAgent: boolean;
  openedByTouchRef: RefObject<boolean>;
};
export function AttachMenuTrigger({
  autoVerifyOn,
  checkAnswer,
  toolsOpen,
  willAskAgent,
  openedByTouchRef,
}: AttachMenuTriggerProps) {
  return (
    <Popover.Trigger asChild>
      <button
        type="button"
        className={cn(
          "compact-plus-btn attach-btn",
          toolsOpen && "is-open",
          willAskAgent && checkAnswer && !autoVerifyOn && "has-active",
        )}
        aria-label="Attachments and options"
        title="Attachments and options"
        onPointerDown={(e) => {
          openedByTouchRef.current = e.pointerType === "touch";
        }}
        onKeyDown={() => {
          openedByTouchRef.current = false;
        }}
      >
        <Plus size={16} />
      </button>
    </Popover.Trigger>
  );
}
type AttachFromComputerItemProps = {
  sources: FileSource[];
  setToolsOpen: Dispatch<SetStateAction<boolean>>;
  skipFocusRestoreRef: RefObject<boolean>;
  setPicking: Dispatch<SetStateAction<boolean>>;
};
export function AttachFromComputerItem({
  sources,
  setToolsOpen,
  skipFocusRestoreRef,
  setPicking,
}: AttachFromComputerItemProps) {
  return (
    <button
      type="button"
      className="composer-sheet-item"
      onClick={() => {
        skipFocusRestoreRef.current = true;
        setToolsOpen(false);
        setPicking(true);
      }}
    >
      <Cloud size={15} />
      <span className="composer-sheet-lbl">
        {sources.length === 1 ? `From ${sources[0]!.name}` : "From other places"}
      </span>
    </button>
  );
}
type VerifyToggleItemProps = {
  sending: boolean;
  uploading: boolean;
  autoVerifyOn: boolean;
  checkAnswer: boolean;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
};
export function VerifyToggleItem({
  sending,
  uploading,
  autoVerifyOn,
  checkAnswer,
  setCheckAnswer,
}: VerifyToggleItemProps) {
  return (
    <>
      <div className="composer-sheet-sep" />
      {autoVerifyOn ? (
        <div className="composer-sheet-item is-static">
          <ShieldCheck size={15} />
          <span className="composer-sheet-lbl">Auto-checked</span>
          <span className="composer-sheet-pill is-muted">Room</span>
        </div>
      ) : (
        <button
          type="button"
          className={cn("composer-sheet-item", checkAnswer && "is-on")}
          aria-pressed={checkAnswer}
          disabled={sending || uploading}
          onClick={() => setCheckAnswer((v) => !v)}
        >
          <ShieldCheck size={15} />
          <span className="composer-sheet-lbl">Check this answer</span>
          <span className={cn("composer-sheet-pill", checkAnswer && "is-on")}>
            {checkAnswer ? "On" : "Off"}
          </span>
        </button>
      )}
    </>
  );
}
type AttachMenuProps = {
  activeTaskId: string | null | undefined;
  sending: boolean;
  uploading: boolean;
  canExternalSources: boolean;
  canVerification: boolean;
  autoVerifyOn: boolean;
  sources: FileSource[];
  checkAnswer: boolean;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  toolsOpen: boolean;
  setToolsOpen: Dispatch<SetStateAction<boolean>>;
  willAskAgent: boolean;
  hasEnabledSkills: boolean;
  composerPopovers: ReturnType<typeof useComposerPopovers>;
  setPicking: Dispatch<SetStateAction<boolean>>;
  fileInputRef: RefObject<HTMLInputElement | null>;
};
export function AttachMenu({
  activeTaskId,
  sending,
  uploading,
  canExternalSources,
  canVerification,
  autoVerifyOn,
  sources,
  checkAnswer,
  setCheckAnswer,
  toolsOpen,
  setToolsOpen,
  willAskAgent,
  hasEnabledSkills,
  composerPopovers,
  setPicking,
  fileInputRef,
}: AttachMenuProps) {
  const {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    openSlashSkills,
  } = composerPopovers;

  return (
    <Popover.Root open={toolsOpen} onOpenChange={handlePopoverOpenChange(setToolsOpen)}>
      <AttachMenuTrigger
        autoVerifyOn={autoVerifyOn}
        checkAnswer={checkAnswer}
        toolsOpen={toolsOpen}
        willAskAgent={willAskAgent}
        openedByTouchRef={openedByTouchRef}
      />
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={12}
          collisionPadding={{ top: 64, bottom: 12, left: 12, right: 12 }}
          aria-label="Composer tools"
          className="composer-sheet-pop"
          data-testid="composer-mobile-tools"
          onOpenAutoFocus={handlePopoverOpenAutoFocus}
          onCloseAutoFocus={handlePopoverCloseAutoFocus}
        >
          <button
            type="button"
            className="composer-sheet-item"
            onClick={() => {
              skipFocusRestoreRef.current = true;
              setToolsOpen(false);
              fileInputRef.current?.click();
            }}
          >
            <Paperclip size={15} />
            <span className="composer-sheet-lbl">Attach file</span>
          </button>
          {canExternalSources && sources.length > 0 && (
            <AttachFromComputerItem
              sources={sources}
              setToolsOpen={setToolsOpen}
              skipFocusRestoreRef={skipFocusRestoreRef}
              setPicking={setPicking}
            />
          )}
          {willAskAgent && hasEnabledSkills && (
            <button
              type="button"
              className="composer-sheet-item"
              onClick={() => {
                skipFocusRestoreRef.current = true;
                setToolsOpen(false);
                openSlashSkills();
              }}
            >
              <Wand2 size={15} />
              <span className="composer-sheet-lbl">Browse skills</span>
              <span className="composer-sheet-meta">/</span>
            </button>
          )}
          {willAskAgent && canVerification && !activeTaskId && (
            <VerifyToggleItem
              sending={sending}
              uploading={uploading}
              autoVerifyOn={autoVerifyOn}
              checkAnswer={checkAnswer}
              setCheckAnswer={setCheckAnswer}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
