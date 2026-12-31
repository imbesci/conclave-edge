import type { Space } from "@/lib/api";
import { Command } from "cmdk";
import { Loader2, Search, X } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";

type PaletteInputBarProps = {
  onOpenChange: (open: boolean) => void;
  currentSpace: Space | null | undefined;
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
  searching: boolean;
  handleInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
};
export function PaletteInputBar({
  onOpenChange,
  currentSpace,
  inputRef,
  query,
  setQuery,
  scopedSpace,
  setScopedSpace,
  searching,
  handleInputKeyDown,
}: PaletteInputBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] px-3.5 py-2.5 max-[640px]:px-2.5 max-[640px]:py-[9px]">
      <Search size={16} className="shrink-0 text-muted-foreground" />
      {scopedSpace && (
        <span
          className="inline-flex max-w-[220px] shrink-0 items-center gap-[5px] rounded-full border border-[var(--accent-line)] bg-[var(--accent-bg)] px-2 py-0.5 text-[12px] font-medium text-[var(--accent-ink)]"
          data-testid="cmdk-room-scope"
        >
          <span className="truncate">in: {scopedSpace.name}</span>
          <button
            type="button"
            aria-label="Search all spaces"
            className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 text-inherit"
            onClick={() => {
              setScopedSpace(null);
              inputRef.current?.focus();
            }}
          >
            <X size={12} />
          </button>
        </span>
      )}
      <div className="flex min-w-[160px] flex-1 items-center gap-2">
        <Command.Input
          ref={inputRef}
          value={query}
          onValueChange={setQuery}
          onKeyDown={handleInputKeyDown}
          aria-label="Search messages, files, notes, skills, and commands"
          placeholder={
            scopedSpace
              ? `Search in ${scopedSpace.name}…`
              : "Search messages, files, notes, skills, or run a command…"
          }
          maxLength={300}
          className="min-w-0 flex-1 border-0 bg-transparent text-[14.5px] leading-[1.4] text-[var(--text)] outline-none placeholder:text-[var(--muted-text)]"
        />
        {searching && <Loader2 size={14} className="shrink-0 animate-spin text-muted-foreground" />}
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            className="inline-flex h-[22px] w-[22px] max-[640px]:h-7 max-[640px]:w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--muted-text)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
      {currentSpace && !scopedSpace && (
        <button
          type="button"
          className="inline-flex max-w-[180px] shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11.5px] text-[var(--muted-text)] hover:border-[var(--brand-accent)] hover:text-[var(--text)]"
          title={`Narrow to ${currentSpace.name} (Tab)`}
          onClick={() => {
            setScopedSpace(currentSpace);
            inputRef.current?.focus();
          }}
        >
          <span className="truncate">In this space</span>
          <kbd className="cmdk-kbd hide-sm">Tab</kbd>
        </button>
      )}
      <kbd className="cmdk-kbd hide-sm">Esc</kbd>
      <button
        type="button"
        aria-label="Close search"
        className="hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] max-[640px]:inline-flex"
        onClick={() => onOpenChange(false)}
      >
        <X size={14} />
      </button>
    </div>
  );
}
