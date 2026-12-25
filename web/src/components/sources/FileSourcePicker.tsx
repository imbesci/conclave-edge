import { ChevronRight, FileText, Folder, Loader2, Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { SIGN_IN_WINDOW, onSignIn, sourcesApi, type BroughtIn, type FileSource, type SourceItem } from "@/lib/file-sources";
import { cn, formatBytes } from "@/lib/utils";
import { Button } from "../ui/primitives";
import "./sources.css";

type Props = {
  spaceId: string;
  sources: FileSource[];
  /** Signing in changed what is open. */
  onSourcesChanged: () => Promise<void>;
  /** Data rooms take many files at once: they are read afterwards, and ones already there are left out. */
  many?: boolean;
  onBrought: (files: BroughtIn[]) => void;
  onClose: () => void;
};

const AT_ONCE = 3;

/** Pick files from SharePoint, OneDrive or a network folder, and copy them into the room. */
export function FileSourcePicker({ spaceId, sources, onSourcesChanged, many = false, onBrought, onClose }: Props) {
  const [sourceId, setSourceId] = useState(sources[0]?.source_id ?? "");
  const source = sources.find((s) => s.source_id === sourceId) ?? sources[0];
  const [path, setPath] = useState<{ at: string; name: string }[]>([]);
  const at = path.at(-1)?.at ?? "";
  const [q, setQ] = useState("");
  const [items, setItems] = useState<SourceItem[]>([]);
  const [more, setMore] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "more" | "ready">("loading");
  const [problem, setProblem] = useState("");
  const [picked, setPicked] = useState<Map<string, SourceItem>>(new Map());
  const [failed, setFailed] = useState<Map<string, string>>(new Map());
  const [bringing, setBringing] = useState<{ done: number; all: number } | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const open = useRef(true);
  const loading = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDivElement>(null);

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

  // Noted before the search field takes the focus, so it goes back to the button that opened this.
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    if (!dialog.current?.contains(document.activeElement)) dialog.current?.focus();
    return () => before?.focus?.();
  }, [before]);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  useEffect(
    () =>
      onSignIn(() => {
        setSigningIn(false);
        void onSourcesChanged();
      }),
    [onSourcesChanged],
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Tab") return keepFocusIn(dialog.current, e);
      if (e.key !== "Escape" || bringing) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onClose, bringing]);

  if (!source) return null;

  const signIn = async () => {
    // Opened right on the click, or the browser blocks it.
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

  const files = items.filter((i) => !i.folder && !i.problem);
  const allPicked = files.length > 0 && files.every((f) => picked.has(f.at));
  const n = picked.size;

  return createPortal(
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && !bringing && onClose()}>
      <div ref={dialog} tabIndex={-1} className="source-picker" role="dialog" aria-modal="true" aria-label="Add files" data-testid="conclave-source-picker">
        <header className="source-head">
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
            <h2>{source.name}</h2>
          )}
          <Button size="icon" variant="ghost" aria-label="Close" disabled={Boolean(bringing)} onClick={onClose}>
            <X size={15} />
          </Button>
        </header>

        {!source.connected ? (
          <div className="page-empty source-body">
            <h2>Sign in to {source.name}</h2>
            <p>You’ll see what you can open there, and nothing else. Only the files you pick are copied here.</p>
            <Button variant="accent" onClick={() => void signIn()}>
              {signingIn ? "Open the sign-in again" : "Sign in with Microsoft"}
            </Button>
          </div>
        ) : (
          <>
            <div className="source-bar">
              {path.length > 0 && (
                <nav className="source-path" aria-label="Folder">
                  <button type="button" className="link-btn" onClick={() => goTo([])}>
                    {source.name}
                  </button>
                  {path.map((p, i) => (
                    <span key={p.at}>
                      <ChevronRight size={12} aria-hidden />
                      <button
                        type="button"
                        className="link-btn truncate"
                        disabled={i === path.length - 1}
                        onClick={() => goTo(path.slice(0, i + 1))}
                      >
                        {p.name}
                      </button>
                    </span>
                  ))}
                </nav>
              )}
              <div className="page-search">
                <Search size={14} />
                <input autoFocus aria-label="Search files" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            </div>
            <div className="source-body" aria-busy={state !== "ready"}>
              {problem && (
                <div className="alert-box" role="alert">
                  {problem}{" "}
                  <button type="button" className="link-btn" onClick={() => void load()}>
                    Try again
                  </button>
                </div>
              )}
              {state === "loading" ? (
                <div className="source-wait lbl">
                  <Loader2 size={14} className="animate-spin" /> Loading…
                </div>
              ) : (
                <>
                  {items.map((it) =>
                    it.folder ? (
                      <button key={it.at} type="button" className="source-item" onClick={() => goTo([...path, it])}>
                        <span />
                        <Folder size={15} />
                        <Name item={it} />
                        <ChevronRight size={14} />
                      </button>
                    ) : (
                      <label key={it.at} className={cn("source-item", it.problem && "is-off")} title={it.problem || it.name}>
                        <input
                          type="checkbox"
                          checked={picked.has(it.at)}
                          disabled={Boolean(it.problem || bringing)}
                          onChange={(e) => pick([it], e.target.checked)}
                        />
                        <FileText size={15} />
                        <Name item={it} failed={failed.get(it.at)} />
                        <span className="lbl">{it.size !== null && formatBytes(it.size)}</span>
                      </label>
                    ),
                  )}
                  {!items.length && !problem && (
                    <p className="source-wait lbl">{q.trim() ? "Nothing here has that name." : "This folder is empty."}</p>
                  )}
                  {more && (
                    <Button variant="ghost" disabled={state === "more"} onClick={() => void load(more)}>
                      {state === "more" ? "Loading…" : "Show more"}
                    </Button>
                  )}
                </>
              )}
            </div>
            <footer className="source-foot">
              <div className="source-note">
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
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Tab goes round inside the dialog. */
function keepFocusIn(box: HTMLElement | null, e: KeyboardEvent) {
  const all = [...(box?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)") ?? [])];
  const from = document.activeElement;
  const edge = e.shiftKey ? all[0] : all.at(-1);
  if (!all.length || (from !== edge && from !== box && box?.contains(from))) return;
  e.preventDefault();
  (e.shiftKey ? all.at(-1) : all[0])?.focus();
}

function Name({ item, failed }: { item: SourceItem; failed?: string }) {
  const under = failed || item.problem || item.where;
  return (
    <span className="source-name">
      <span className="truncate">{item.name}</span>
      {under && <small className={cn("truncate", failed && "is-bad")}>{under}</small>}
    </span>
  );
}
