import { type FileSource, type SourceItem, sourcesApi, onSignIn } from "@/lib/files/file-sources";
import {
  type Dispatch,
  type SetStateAction,
  type RefObject,
  useState,
  useRef,
  useCallback,
  useEffect,
} from "react";

type UseFolderListingOptions = {
  onSourcesChanged: () => Promise<void>;
  source: FileSource;
  at: string;
  q: string;
  setItems: Dispatch<SetStateAction<SourceItem[]>>;
};
export function useFolderListing({ onSourcesChanged, source, at, q, setItems }: UseFolderListingOptions): {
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
