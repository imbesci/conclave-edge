import * as Dialog from "@radix-ui/react-dialog";
import { ChevronRight, FileText, Folder, Loader2, Search, X } from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import {
  SIGN_IN_WINDOW,
  onSignIn,
  sourcesApi,
  type BroughtIn,
  type FileSource,
  type SourceItem,
} from "@/lib/file-sources";
import { cn, formatBytes } from "@/lib/utils";
import { useDialogLayerProps } from "../ui/Modal";
import { Button } from "../ui/primitives";

type Props = {
  spaceId: string;
  sources: FileSource[];
  onSourcesChanged: () => Promise<void>;
  many?: boolean;
  onBrought: (files: BroughtIn[]) => void;
  onClose: () => void;
};

const AT_ONCE = 3;

type UseFolderListingOptions = {
  onSourcesChanged: () => Promise<void>;
  source: FileSource;
  at: string;
  q: string;
  setItems: Dispatch<SetStateAction<SourceItem[]>>;
};

function useFolderListing({ onSourcesChanged, source, at, q, setItems }: UseFolderListingOptions): {
  more: string | null;
  state: "ready" | "loading" | "more";
  problem: string;
  load: (next?: string) => Promise<void>;
  open: RefObject<boolean>;
  signingIn: boolean;
  setSigningIn: Dispatch<SetStateAction<boolean>>;
} {
  const [more, setMore] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "more" | "ready">("loading");
  const [problem, setProblem] = useState("");
  const loading = useRef<AbortController | null>(null);
  const load = useCallback(
    async (next = "") => {
      if (!source?.connected) return;
      loading.current?.abort();
      const mine = new AbortController();
      loading.current = mine;
      setState(next ? "more" : "loading");
      setProblem("");
      try {
        const page = await sourcesApi.items(source.source_id, at, q.trim(), next, mine.signal);
        if (mine.signal.aborted) return;
        setItems((was) => (next ? [...was, ...page.items] : page.items));
        setMore(page.more);
      } catch (err) {
        if (mine.signal.aborted) return;
        if (!next) setItems([]);
        setProblem((err as Error).message);
      }
      setState("ready");
    },
    [source?.source_id, source?.connected, at, q],
  );
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), q ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      loading.current?.abort();
    };
  }, [load, q]);
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => before?.focus?.(), [before]);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const [signingIn, setSigningIn] = useState(false);
  useEffect(
    () =>
      onSignIn(() => {
        setSigningIn(false);
        void onSourcesChanged();
      }),
    [onSourcesChanged],
  );
  return { more, state, problem, load, open, signingIn, setSigningIn };
}

type UseBringFilesOptions = {
  spaceId: string;
  many: boolean;
  onBrought: (files: BroughtIn[]) => void;
  onClose: () => void;
  source: FileSource;
  setBringing: Dispatch<SetStateAction<{ done: number; all: number } | null>>;
  open: RefObject<boolean>;
  picked: Map<string, SourceItem>;
  setPicked: Dispatch<SetStateAction<Map<string, SourceItem>>>;
  setFailed: Dispatch<SetStateAction<Map<string, string>>>;
};

function useBringFiles({
  spaceId,
  many,
  onBrought,
  onClose,
  source,
  setBringing,
  open,
  picked,
  setPicked,
  setFailed,
}: UseBringFilesOptions) {
  const pick = (some: SourceItem[], on: boolean) =>
    setPicked((was) => {
      const next = new Map(was);
      for (const it of some) on ? next.set(it.at, it) : next.delete(it.at);
      return next;
    });
  const bring = async () => {
    const queue = [...picked.values()];
    const wrong = new Map<string, string>();
    const brought: BroughtIn[] = [];
    let done = 0;
    let next = 0;
    setFailed(new Map());
    setBringing({ done, all: queue.length });
    const worker = async () => {
      while (next < queue.length && open.current) {
        const it = queue[next++]!;
        try {
          brought.push(
            await sourcesApi.bringIn(spaceId, source.source_id, it.at, {
              post_message: false,
              skip_known: many,
              background: many,
            }),
          );
        } catch (err) {
          wrong.set(it.at, (err as Error).message);
        }
        setBringing({ done: ++done, all: queue.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
    if (brought.length) onBrought(brought);
    if (!open.current) return;
    setBringing(null);
    if (!wrong.size) return onClose();
    setFailed(wrong);
    setPicked(new Map(queue.filter((it) => wrong.has(it.at)).map((it) => [it.at, it])));
  };
  return { pick, bring };
}

type SourceTabsProps = {
  sources: FileSource[];
  onClose: () => void;
  source: FileSource;
  bringing: { done: number; all: number } | null;
  choose: (id: string) => void;
};

function SourceTabs({ sources, onClose, source, bringing, choose }: SourceTabsProps) {
  return (
    <header className="flex items-center justify-between gap-3 py-3 pr-3 pl-[18px]">
      {sources.length > 1 ? (
        <div className="seg" role="group" aria-label="Where from">
          {sources.map((s) => (
            <button
              key={s.source_id}
              type="button"
              className={cn(s.source_id === source.source_id && "on")}
              aria-pressed={s.source_id === source.source_id}
              disabled={Boolean(bringing)}
              onClick={() => choose(s.source_id)}
            >
              {s.name}
            </button>
          ))}
        </div>
      ) : (
        <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em]">{source.name}</h2>
      )}
      <Button size="icon" variant="ghost" aria-label="Close" disabled={Boolean(bringing)} onClick={onClose}>
        <X size={15} />
      </Button>
    </header>
  );
}

type FolderPathProps = {
  source: FileSource;
  path: { at: string; name: string }[];
  q: string;
  setQ: Dispatch<SetStateAction<string>>;
  goTo: (next: { at: string; name: string }[]) => void;
};

function FolderPath({ source, path, q, setQ, goTo }: FolderPathProps) {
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

type FolderItemsProps = {
  path: { at: string; name: string }[];
  bringing: { done: number; all: number } | null;
  q: string;
  items: SourceItem[];
  more: string | null;
  state: "ready" | "loading" | "more";
  problem: string;
  load: (next?: string) => Promise<void>;
  picked: Map<string, SourceItem>;
  failed: Map<string, string>;
  goTo: (next: { at: string; name: string }[]) => void;
  pick: (some: SourceItem[], on: boolean) => void;
};

function FolderItems({
  path,
  bringing,
  q,
  items,
  more,
  state,
  problem,
  load,
  picked,
  failed,
  goTo,
  pick,
}: FolderItemsProps) {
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

function PickerFooter({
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

type UseSourceSignInOptions = {
  onSourcesChanged: () => Promise<void>;
  source: FileSource;
  setPath: Dispatch<SetStateAction<{ at: string; name: string }[]>>;
  setItems: Dispatch<SetStateAction<SourceItem[]>>;
  setSigningIn: Dispatch<SetStateAction<boolean>>;
};

function useSourceSignIn({
  onSourcesChanged,
  source,
  setPath,
  setItems,
  setSigningIn,
}: UseSourceSignInOptions) {
  const signIn = async () => {
    const win = window.open("", SIGN_IN_WINDOW, "popup,width=520,height=680");
    setSigningIn(true);
    try {
      const { url } = await sourcesApi.connect(source.source_id);
      if (win) win.location.href = url;
      else window.location.assign(url);
    } catch (err) {
      win?.close();
      setSigningIn(false);
      toast.error((err as Error).message);
    }
  };
  const signOut = async () => {
    try {
      await sourcesApi.disconnect(source.source_id);
      setItems([]);
      setPath([]);
      await onSourcesChanged();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  return { signIn, signOut };
}

type SourceFolderBrowserProps = {
  source: FileSource;
  path: { at: string; name: string }[];
  bringing: { done: number; all: number } | null;
  items: SourceItem[];
  q: string;
  setQ: Dispatch<SetStateAction<string>>;
  more: string | null;
  state: "ready" | "loading" | "more";
  problem: string;
  load: (next?: string) => Promise<void>;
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

function SourceFolderBrowser({
  source,
  path,
  bringing,
  items,
  q,
  setQ,
  more,
  state,
  problem,
  load,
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
        more={more}
        state={state}
        problem={problem}
        load={load}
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

export function FileSourcePicker({
  spaceId,
  sources,
  onSourcesChanged,
  many = false,
  onBrought,
  onClose,
}: Props) {
  const [sourceId, setSourceId] = useState(sources[0]?.source_id ?? "");
  const source = sources.find((s) => s.source_id === sourceId) ?? sources[0];
  const [path, setPath] = useState<{ at: string; name: string }[]>([]);
  const at = path.at(-1)?.at ?? "";
  const [bringing, setBringing] = useState<{ done: number; all: number } | null>(null);
  const { modal, contentProps } = useDialogLayerProps({
    dismissOnOutside: !bringing,
    onEscapeKeyDown: (e) => {
      if (bringing) e.preventDefault();
    },
  });
  const [items, setItems] = useState<SourceItem[]>([]);
  const [q, setQ] = useState("");
  const { more, state, problem, load, open, signingIn, setSigningIn } = useFolderListing({
    onSourcesChanged,
    source,
    at,
    q,
    setItems,
  });
  const [failed, setFailed] = useState<Map<string, string>>(new Map());
  const [picked, setPicked] = useState<Map<string, SourceItem>>(new Map());
  if (!source) return null;
  const { signIn, signOut } = useSourceSignIn({ onSourcesChanged, source, setPath, setItems, setSigningIn });
  const choose = (id: string) => {
    setSourceId(id);
    setPath([]);
    setQ("");
    setItems([]);
    setPicked(new Map());
    setFailed(new Map());
  };
  const goTo = (next: typeof path) => {
    setPath(next);
    setQ("");
  };
  const { pick, bring } = useBringFiles({
    spaceId,
    many,
    onBrought,
    onClose,
    source,
    setBringing,
    open,
    picked,
    setPicked,
    setFailed,
  });
  const files = items.filter((i) => !i.folder && !i.problem);
  const allPicked = files.length > 0 && files.every((f) => picked.has(f.at));
  const n = picked.size;
  return (
    <Dialog.Root
      open
      modal={modal}
      onOpenChange={(next) => {
        if (!next && !bringing) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" style={{ zIndex: 100 }}>
          <Dialog.Content
            className="flex w-full max-w-[640px] h-[min(600px,90dvh)] flex-col overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--card)] shadow-[var(--shadow-float)] focus:outline-none"
            aria-label="Add files"
            aria-describedby={undefined}
            data-testid="conclave-source-picker"
            onOpenAutoFocus={(e) => {
              const root =
                e.currentTarget instanceof Element
                  ? e.currentTarget
                  : e.target instanceof Element
                    ? e.target
                    : null;
              const inp = root?.querySelector<HTMLInputElement>(
                'input[type="search"], input[placeholder*="Search"]',
              );
              if (inp) {
                e.preventDefault();
                inp.focus();
              }
            }}
            {...contentProps}
          >
            <Dialog.Title className="sr-only">Add files</Dialog.Title>
            <SourceTabs
              sources={sources}
              onClose={onClose}
              source={source}
              bringing={bringing}
              choose={choose}
            />

            {!source.connected ? (
              <div className="page-empty flex-1 min-h-0 overflow-y-auto justify-center p-6">
                <h2>Sign in to {source.name}</h2>
                <p>
                  You’ll see what you can open there, and nothing else. Only the files you pick are copied
                  here.
                </p>
                <Button variant="accent" onClick={() => void signIn()}>
                  {signingIn ? "Open the sign-in again" : "Sign in with Microsoft"}
                </Button>
              </div>
            ) : (
              <SourceFolderBrowser
                source={source}
                path={path}
                bringing={bringing}
                items={items}
                q={q}
                setQ={setQ}
                more={more}
                state={state}
                problem={problem}
                load={load}
                failed={failed}
                picked={picked}
                signOut={signOut}
                goTo={goTo}
                pick={pick}
                bring={bring}
                files={files}
                allPicked={allPicked}
                n={n}
              />
            )}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const ROW_CLS =
  "grid w-full min-h-10 grid-cols-[16px_16px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-lg border-0 bg-transparent px-3 py-[5px] text-left font-[inherit] text-[13px] text-[var(--text)] cursor-pointer hover:bg-[var(--hover)]";

function Name({ item, failed }: { item: SourceItem; failed?: string }) {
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
