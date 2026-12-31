import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { type Dispatch, type RefObject, type SetStateAction, useState } from "react";
import { toast } from "sonner";

import {
  SIGN_IN_WINDOW,
  sourcesApi,
  type BroughtIn,
  type FileSource,
  type SourceItem,
} from "@/lib/files/file-sources";
import { cn } from "@/lib/utils";
import { useDialogLayerProps } from "../../ui/Modal";
import { Button } from "@/components/ui/Button";
import { useBringFiles } from "./useBringFiles";
import { useFolderListing } from "./useFolderListing";
import { SourceFolderBrowser } from "./SourceFolderBrowser";

type Props = {
  spaceId: string;
  sources: FileSource[];
  onSourcesChanged: () => Promise<void>;
  many?: boolean;
  onBrought: (files: BroughtIn[]) => void;
  onClose: () => void;
};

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

type UseSourceBrowsingOptions = {
  props: Props;
  setSourceId: Dispatch<SetStateAction<string>>;
  source: FileSource;
  path: { at: string; name: string }[];
  setPath: Dispatch<SetStateAction<{ at: string; name: string }[]>>;
  setBringing: Dispatch<SetStateAction<{ done: number; all: number } | null>>;
  setItems: Dispatch<SetStateAction<SourceItem[]>>;
  setQ: Dispatch<SetStateAction<string>>;
  folderListing: ReturnType<typeof useFolderListing>;
  setFailed: Dispatch<SetStateAction<Map<string, string>>>;
  picked: Map<string, SourceItem>;
  setPicked: Dispatch<SetStateAction<Map<string, SourceItem>>>;
};

function useSourceBrowsing({
  props,
  setSourceId,
  source,
  path,
  setPath,
  setBringing,
  setItems,
  setQ,
  folderListing,
  setFailed,
  picked,
  setPicked,
}: UseSourceBrowsingOptions) {
  const { spaceId, onSourcesChanged, many = false, onBrought, onClose } = props;
  const { open, setSigningIn } = folderListing;
  const sourceSignIn = useSourceSignIn({ onSourcesChanged, source, setPath, setItems, setSigningIn });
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
  const bringFiles = useBringFiles({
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
  return { sourceSignIn, choose, goTo, bringFiles };
}

function focusSearchField(e: Event) {
  const root =
    e.currentTarget instanceof Element ? e.currentTarget : e.target instanceof Element ? e.target : null;
  const inp = root?.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="Search"]');
  if (inp) {
    e.preventDefault();
    inp.focus();
  }
}

type SignInPromptProps = { source: FileSource; signingIn: boolean; signIn: () => Promise<void> };

function SignInPrompt({ source, signingIn, signIn }: SignInPromptProps) {
  return (
    <div className="page-empty flex-1 min-h-0 overflow-y-auto justify-center p-6">
      <h2>Sign in to {source.name}</h2>
      <p>You’ll see what you can open there, and nothing else. Only the files you pick are copied here.</p>
      <Button variant="accent" onClick={() => void signIn()}>
        {signingIn ? "Open the sign-in again" : "Sign in with Microsoft"}
      </Button>
    </div>
  );
}

type FolderBrowserProps = {
  source: FileSource;
  path: { at: string; name: string }[];
  bringing: { done: number; all: number } | null;
  items: SourceItem[];
  q: string;
  setQ: Dispatch<SetStateAction<string>>;
  folderListing: {
    more: string | null;
    state: "ready" | "loading" | "more";
    problem: string;
    load: (next?: string) => Promise<void>;
    open: RefObject<boolean>;
    signingIn: boolean;
    setSigningIn: Dispatch<SetStateAction<boolean>>;
  };
  failed: Map<string, string>;
  picked: Map<string, SourceItem>;
  goTo: (next: { at: string; name: string }[]) => void;
  bringFiles: ReturnType<typeof useSourceBrowsing>["bringFiles"];
  signOut: () => Promise<void>;
};

function FolderBrowser({
  source,
  path,
  bringing,
  items,
  q,
  setQ,
  folderListing,
  failed,
  picked,
  goTo,
  bringFiles,
  signOut,
}: FolderBrowserProps) {
  const { pick, bring } = bringFiles;
  const files = items.filter((i) => !i.folder && !i.problem);
  const allPicked = files.length > 0 && files.every((f) => picked.has(f.at));
  return (
    <SourceFolderBrowser
      source={source}
      path={path}
      bringing={bringing}
      items={items}
      q={q}
      setQ={setQ}
      folderListing={folderListing}
      failed={failed}
      picked={picked}
      signOut={signOut}
      goTo={goTo}
      pick={pick}
      bring={bring}
      files={files}
      allPicked={allPicked}
      n={picked.size}
    />
  );
}

export function FileSourcePicker(props: Props) {
  const { sources, onSourcesChanged, onClose } = props;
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
  const folderListing = useFolderListing({
    onSourcesChanged,
    source,
    at,
    q,
    setItems,
  });
  const { signingIn } = folderListing;
  const [failed, setFailed] = useState<Map<string, string>>(new Map());
  const [picked, setPicked] = useState<Map<string, SourceItem>>(new Map());
  if (!source) return null;
  const { sourceSignIn, choose, goTo, bringFiles } = useSourceBrowsing({
    props,
    setSourceId,
    source,
    path,
    setPath,
    setBringing,
    setItems,
    setQ,
    folderListing,
    setFailed,
    picked,
    setPicked,
  });
  const { signIn, signOut } = sourceSignIn;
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
              focusSearchField(e);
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
              <SignInPrompt source={source} signingIn={signingIn} signIn={signIn} />
            ) : (
              <FolderBrowser
                source={source}
                path={path}
                bringing={bringing}
                items={items}
                q={q}
                setQ={setQ}
                folderListing={folderListing}
                failed={failed}
                picked={picked}
                goTo={goTo}
                bringFiles={bringFiles}
                signOut={signOut}
              />
            )}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
