import { Button } from "@/components/ui/Button";
import type { FileSource, SourceItem } from "@/lib/files/file-sources";
import { cn } from "@/lib/utils";
import { Loader2, ChevronRight, Search } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { FolderItems } from "./FolderItems";
import { useFolderListing } from "./useFolderListing";

type FolderPathProps = {
  source: FileSource;
  path: { at: string; name: string }[];
  q: string;
  setQ: Dispatch<SetStateAction<string>>;
  goTo: (next: { at: string; name: string }[]) => void;
};
export function FolderPath({ source, path, q, setQ, goTo }: FolderPathProps) {
  return (
    <div className="flex items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--line)] px-[18px] pb-2.5 max-[560px]:flex-col max-[560px]:items-stretch">
      {path.length > 0 && (
        <nav
          className="flex flex-1 min-w-0 items-center gap-1 text-[13px] text-[var(--muted-text)]"
          aria-label="Folder"
        >
          <button type="button" className="link-btn max-w-[160px] text-inherit" onClick={() => goTo([])}>
            {source.name}
          </button>
          {path.map((p, i) => (
            <span key={p.at} className="flex min-w-0 items-center gap-1">
              <ChevronRight size={12} aria-hidden />
              <button
                type="button"
                className="link-btn truncate max-w-[160px] text-inherit disabled:text-[var(--text)] disabled:font-[550] disabled:no-underline disabled:cursor-default"
                disabled={i === path.length - 1}
                onClick={() => goTo(path.slice(0, i + 1))}
              >
                {p.name}
              </button>
            </span>
          ))}
        </nav>
      )}
      <div
        className={cn(
          "page-search max-[560px]:!flex-none max-[560px]:!max-w-none",
          path.length === 0 ? "!flex-1 !max-w-none" : "!flex-[0_1_200px]",
        )}
      >
        <Search size={14} />
        <input
          autoFocus
          aria-label="Search files"
          placeholder="Search…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
    </div>
  );
}
type PickerFooterProps = {
  source: FileSource;
  bringing: { done: number; all: number } | null;
  failed: Map<string, string>;
  signOut: () => Promise<void>;
  pick: (some: SourceItem[], on: boolean) => void;
  bring: () => Promise<void>;
  files: SourceItem[];
  allPicked: boolean;
  n: number;
};
export function PickerFooter({
  source,
  bringing,
  failed,
  signOut,
  pick,
  bring,
  files,
  allPicked,
  n,
}: PickerFooterProps) {
  return (
    <footer className="flex items-center gap-3 border-t border-[var(--line)] py-2.5 pr-3 pl-[18px]">
      <div className="mr-auto flex min-w-0 flex-wrap items-baseline gap-x-3.5 gap-y-0.5">
        {bringing ? (
          <span className="lbl" role="status">
            Copying {Math.min(bringing.done + 1, bringing.all)} of {bringing.all}…
          </span>
        ) : failed.size ? (
          <span className="state is-bad lbl" role="alert">
            {failed.size === 1 ? "1 file wasn’t added" : `${failed.size} files weren’t added`}
          </span>
        ) : (
          <>
            {files.length > 1 && (
              <button type="button" className="link-btn" onClick={() => pick(files, !allPicked)}>
                {allPicked ? "Pick none" : `Pick all ${files.length}`}
              </button>
            )}
            {n > 0 ? (
              <span className="lbl">Everyone in the room can open what you add.</span>
            ) : (
              source.account && (
                <span className="lbl truncate">
                  {source.account}{" "}
                  <button type="button" className="link-btn" onClick={() => void signOut()}>
                    Sign out
                  </button>
                </span>
              )
            )}
          </>
        )}
      </div>
      <Button variant="accent" disabled={!n || Boolean(bringing)} onClick={() => void bring()}>
        {bringing && <Loader2 size={13} className="animate-spin" />}
        {failed.size ? "Try again" : n > 1 ? `Add ${n} files` : "Add file"}
      </Button>
    </footer>
  );
}
type SourceFolderBrowserProps = {
  source: FileSource;
  path: { at: string; name: string }[];
  bringing: { done: number; all: number } | null;
  items: SourceItem[];
  q: string;
  setQ: Dispatch<SetStateAction<string>>;
  folderListing: ReturnType<typeof useFolderListing>;
  failed: Map<string, string>;
  picked: Map<string, SourceItem>;
  signOut: () => Promise<void>;
  goTo: (next: { at: string; name: string }[]) => void;
  pick: (some: SourceItem[], on: boolean) => void;
  bring: () => Promise<void>;
  files: SourceItem[];
  allPicked: boolean;
  n: number;
};
export function SourceFolderBrowser({
  source,
  path,
  bringing,
  items,
  q,
  setQ,
  folderListing,
  failed,
  picked,
  signOut,
  goTo,
  pick,
  bring,
  files,
  allPicked,
  n,
}: SourceFolderBrowserProps) {
  return (
    <>
      <FolderPath source={source} path={path} q={q} setQ={setQ} goTo={goTo} />
      <FolderItems
        path={path}
        bringing={bringing}
        q={q}
        items={items}
        folderListing={folderListing}
        picked={picked}
        failed={failed}
        goTo={goTo}
        pick={pick}
      />
      <PickerFooter
        source={source}
        bringing={bringing}
        failed={failed}
        signOut={signOut}
        pick={pick}
        bring={bring}
        files={files}
        allPicked={allPicked}
        n={n}
      />
    </>
  );
}
