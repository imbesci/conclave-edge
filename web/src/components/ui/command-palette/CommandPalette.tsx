import * as Dialog from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { AlertTriangle, CornerDownLeft } from "lucide-react";
import { type Dispatch, type RefObject, type SetStateAction, useRef, useState } from "react";

import type { Space } from "@/lib/api";
import { useFeatures } from "@/lib/account/feature-flags";
import { useTheme } from "@/lib/interface/theme";
import type { CommandPaletteProps } from "./command-palette-types";
import { PaletteInputBar } from "./PaletteInputBar";
import { PaletteResults } from "./PaletteResults";
import { usePaletteController } from "./usePaletteController";

const FILTER_STARTERS = [
  { token: "in:", label: "room" },
  { token: "from:", label: "person or agent" },
  { token: "type:", label: "kind" },
  { token: "before:", label: "date" },
];

type SearchFiltersProps = {
  inputRef: RefObject<HTMLInputElement | null>;
  setQuery: Dispatch<SetStateAction<string>>;
};

function SearchFilters({ inputRef, setQuery }: SearchFiltersProps) {
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--line)] bg-[var(--panel)] px-3.5 py-1.5 max-[640px]:flex-nowrap max-[640px]:overflow-x-auto max-[640px]:[-webkit-overflow-scrolling:touch] max-[640px]:[scrollbar-width:none] max-[640px]:[&::-webkit-scrollbar]:hidden max-[640px]:gap-[5px] max-[640px]:px-2.5"
      aria-label="Search filters"
    >
      <span className="lbl whitespace-nowrap text-[11px]">Filters:</span>
      {FILTER_STARTERS.map((f) => (
        <button
          key={f.token}
          type="button"
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-[var(--line)] bg-[var(--card)] px-2 py-0.5 max-[640px]:min-h-[28px] text-[11.5px] text-[var(--muted-text)] hover:border-[var(--brand-accent)] hover:text-[var(--text)]"
          onClick={() => {
            setQuery((prev) => (!prev || prev.endsWith(" ") ? `${prev}${f.token}` : `${prev} ${f.token}`));
            inputRef.current?.focus();
          }}
        >
          <code className="font-mono text-[11px] text-[var(--brand-accent)]">{f.token}</code>
          <span>{f.label}</span>
        </button>
      ))}
    </div>
  );
}

type PaletteFooterProps = {
  currentSpace: Space | null | undefined;
  cbRef: RefObject<CommandPaletteProps>;
  scopedSpace: Space | null;
  trimmed: string;
  closeAnd: (fn: () => void) => void;
};

function PaletteFooter({ currentSpace, cbRef, scopedSpace, trimmed, closeAnd }: PaletteFooterProps) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--line)] bg-[var(--panel)] px-3.5 py-[7px] text-[11.5px] text-[var(--muted-text)]">
      <div className="flex flex-wrap items-center gap-2.5 max-[640px]:hidden">
        <span className="inline-flex items-center gap-1">
          <kbd className="cmdk-kbd">↑↓</kbd> Move
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="cmdk-kbd">
            <CornerDownLeft size={10} />
          </kbd>{" "}
          Open
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="cmdk-kbd">⌘↵</kbd> New tab
        </span>
        {currentSpace && (
          <span className="inline-flex items-center gap-1">
            <kbd className="cmdk-kbd">Tab</kbd> {scopedSpace ? "All spaces" : `Only ${currentSpace.name}`}
          </span>
        )}
      </div>
      <button
        type="button"
        className="link-btn text-[12px]"
        onClick={() =>
          closeAnd(() =>
            cbRef.current.onOpenSearchPage({ q: trimmed, spaceId: scopedSpace?.space_id ?? null }),
          )
        }
      >
        Full search →
      </button>
    </div>
  );
}

type PaletteDialogProps = {
  props: CommandPaletteProps;
  cbRef: RefObject<CommandPaletteProps>;
  setSelectedKey: Dispatch<SetStateAction<string>>;
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
  paletteController: ReturnType<typeof usePaletteController>;
  openInNewTabRef: RefObject<boolean>;
};

type PaletteSearchInputProps = {
  props: PaletteDialogProps["props"];
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
  paletteController: PaletteDialogProps["paletteController"];
};

function PaletteSearchInput({
  props,
  inputRef,
  query,
  setQuery,
  scopedSpace,
  setScopedSpace,
  paletteController,
}: PaletteSearchInputProps) {
  const { onOpenChange, currentSpace } = props;
  const { searching, handleInputKeyDown } = paletteController;
  return (
    <PaletteInputBar
      onOpenChange={onOpenChange}
      currentSpace={currentSpace}
      inputRef={inputRef}
      query={query}
      setQuery={setQuery}
      scopedSpace={scopedSpace}
      setScopedSpace={setScopedSpace}
      searching={searching}
      handleInputKeyDown={handleInputKeyDown}
    />
  );
}

type SearchProblemProps = { searchError: string; setRetryTick: Dispatch<SetStateAction<number>> };

function SearchProblem({ searchError, setRetryTick }: SearchProblemProps) {
  return (
    <div
      className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--alert-bg)] px-3.5 py-2 text-[12.5px] text-[var(--alert-ink)]"
      role="alert"
    >
      <span className="inline-flex items-center gap-1.5">
        <AlertTriangle size={14} />
        {searchError}
      </span>
      <button type="button" className="link-btn" onClick={() => setRetryTick((t) => t + 1)}>
        Retry
      </button>
    </div>
  );
}

function PaletteDialog({
  props,
  cbRef,
  setSelectedKey,
  inputRef,
  query,
  setQuery,
  scopedSpace,
  setScopedSpace,
  paletteController,
  openInNewTabRef,
}: PaletteDialogProps) {
  const { open, onOpenChange, currentSpace } = props;
  const {
    searchError,
    setRetryTick,
    trimmed,
    closeAnd,
    activeKey,
    modal,
    contentProps,
    problemsBanner,
    incompleteBanner,
  } = paletteController;
  return (
    <Dialog.Root open={open} modal={modal} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="overlay cmdk-overlay !items-start !pt-[min(10vh,72px)] max-[640px]:!px-2.5 max-[640px]:!pt-[max(12px,env(safe-area-inset-top))] max-[640px]:!pb-[max(12px,env(safe-area-inset-bottom))]"
          data-testid="conclave-command-palette"
        >
          <Dialog.Content
            aria-label="Search everything and commands"
            aria-describedby={undefined}
            {...contentProps}
            className="dialog cmdk-shell !flex !max-h-[min(76vh,620px)] !max-w-[680px] flex-col !gap-0 !overflow-hidden !p-0 max-[640px]:!max-h-[calc(100dvh-max(24px,env(safe-area-inset-top)+env(safe-area-inset-bottom)))] max-[640px]:!max-w-[calc(100vw-20px)] max-[640px]:!rounded-[14px]"
          >
            <Dialog.Title className="sr-only">Search everything and commands</Dialog.Title>
            <Command
              shouldFilter={false}
              vimBindings={false}
              loop
              value={activeKey}
              onValueChange={setSelectedKey}
              label="Search everything and commands"
              className="flex min-h-0 flex-1 flex-col"
            >
              <PaletteSearchInput
                props={props}
                inputRef={inputRef}
                query={query}
                setQuery={setQuery}
                scopedSpace={scopedSpace}
                setScopedSpace={setScopedSpace}
                paletteController={paletteController}
              />

              <SearchFilters inputRef={inputRef} setQuery={setQuery} />

              {searchError && <SearchProblem searchError={searchError} setRetryTick={setRetryTick} />}
              {problemsBanner && (
                <div
                  className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--warn-bg)] px-3.5 py-2 text-[12.5px] text-[var(--warn-ink)]"
                  role="status"
                >
                  <span>{problemsBanner}</span>
                </div>
              )}
              {incompleteBanner && (
                <div
                  className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--warn-bg)] px-3.5 py-2 text-[12.5px] text-[var(--warn-ink)]"
                  role="status"
                >
                  <span>{incompleteBanner}</span>
                </div>
              )}

              <PaletteResults openInNewTabRef={openInNewTabRef} paletteController={paletteController} />

              <PaletteFooter
                currentSpace={currentSpace}
                cbRef={cbRef}
                scopedSpace={scopedSpace}
                trimmed={trimmed}
                closeAnd={closeAnd}
              />
            </Command>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function CommandPalette(props: CommandPaletteProps) {
  const { open, onOpenChange, spaces, recentSpaceIds, currentSpace, hasAdminRole, pendingApprovals } = props;
  const { isDark, toggle } = useTheme();
  const features = useFeatures();
  const cbRef = useRef(props);
  cbRef.current = props;
  const [selectedKey, setSelectedKey] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const searchSeqRef = useRef(0);
  const peopleSeqRef = useRef(0);
  const [query, setQuery] = useState("");
  const [scopedSpace, setScopedSpace] = useState<Space | null>(null);
  const paletteController = usePaletteController({
    open,
    onOpenChange,
    spaces,
    recentSpaceIds,
    currentSpace,
    hasAdminRole,
    pendingApprovals,
    isDark,
    toggle,
    features,
    cbRef,
    selectedKey,
    setSelectedKey,
    inputRef,
    searchSeqRef,
    peopleSeqRef,
    query,
    setQuery,
    scopedSpace,
    setScopedSpace,
  });
  const openInNewTabRef = useRef(false);
  return (
    <PaletteDialog
      props={props}
      cbRef={cbRef}
      setSelectedKey={setSelectedKey}
      inputRef={inputRef}
      query={query}
      setQuery={setQuery}
      scopedSpace={scopedSpace}
      setScopedSpace={setScopedSpace}
      paletteController={paletteController}
      openInNewTabRef={openInNewTabRef}
    />
  );
}
