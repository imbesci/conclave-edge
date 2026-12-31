import { Button } from "@/components/ui/Button";
import type { SourceItem } from "@/lib/files/file-sources";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/format/figures";
import { ChevronRight, FileText, Folder, Loader2 } from "lucide-react";
import { useFolderListing } from "./useFolderListing";

type FolderItemsProps = {
  path: { at: string; name: string }[];
  bringing: { done: number; all: number } | null;
  q: string;
  items: SourceItem[];
  folderListing: ReturnType<typeof useFolderListing>;
  picked: Map<string, SourceItem>;
  failed: Map<string, string>;
  goTo: (next: { at: string; name: string }[]) => void;
  pick: (some: SourceItem[], on: boolean) => void;
};

export function FolderItems({
  path,
  bringing,
  q,
  items,
  folderListing,
  picked,
  failed,
  goTo,
  pick,
}: FolderItemsProps) {
  const { more, state, problem, load } = folderListing;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-1.5" aria-busy={state !== "ready"}>
      {problem && (
        <div className="alert-box" role="alert">
          {problem}{" "}
          <button type="button" className="link-btn" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}
      {state === "loading" ? (
        <div className="lbl m-0 flex items-center justify-center gap-2 py-10">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </div>
      ) : (
        <>
          {items.map((it) =>
            it.folder ? (
              <button key={it.at} type="button" className={ROW_CLS} onClick={() => goTo([...path, it])}>
                <span />
                <Folder size={15} className="text-[var(--muted-text)]" />
                <Name item={it} />
                <ChevronRight size={14} className="text-[var(--muted-text)]" />
              </button>
            ) : (
              <label
                key={it.at}
                className={cn(
                  ROW_CLS,
                  it.problem && "cursor-default text-[var(--muted-text)] hover:bg-transparent",
                )}
                title={it.problem || it.name}
              >
                <input
                  type="checkbox"
                  className="m-0 size-[15px]"
                  checked={picked.has(it.at)}
                  disabled={Boolean(it.problem || bringing)}
                  onChange={(e) => pick([it], e.target.checked)}
                />
                <FileText size={15} className="text-[var(--muted-text)]" />
                <Name item={it} failed={failed.get(it.at)} />
                <span className="lbl">{it.size !== null && formatBytes(it.size)}</span>
              </label>
            ),
          )}
          {!items.length && !problem && (
            <p className="lbl m-0 flex items-center justify-center gap-2 py-10">
              {q.trim() ? "Nothing here has that name." : "This folder is empty."}
            </p>
          )}
          {more && (
            <Button variant="ghost" disabled={state === "more"} onClick={() => void load(more)}>
              {state === "more" ? "Loading…" : "Show more"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
export const ROW_CLS =
  "grid w-full min-h-10 grid-cols-[16px_16px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg border-0 bg-transparent px-3 py-[5px] text-left font-[inherit] text-[13px] text-[var(--text)] cursor-pointer hover:bg-[var(--hover)]";

export function Name({ item, failed }: { item: SourceItem; failed?: string }) {
  const under = failed || item.problem || item.where;
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate">{item.name}</span>
      {under && (
        <small
          className={cn(
            "truncate text-[12px] text-[var(--muted-text)]",
            failed && "text-[var(--alert-ink)] whitespace-normal",
          )}
        >
          {under}
        </small>
      )}
    </span>
  );
}
