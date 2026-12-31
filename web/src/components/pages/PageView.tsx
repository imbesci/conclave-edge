import { ArrowLeft, Loader2, Share2 } from "lucide-react";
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

import { ApiError } from "@/lib/api";
import { pagesApi, type PageShare, type PageInfo } from "@/lib/pages/pages-api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { dateTime } from "@/lib/format/times";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { PageShareDialog } from "./sharing/PageShareDialog";
import { usePageStore } from "./saving/usePageStore";

const words = (err: unknown, otherwise: string) => (err as Error).message || otherwise;

type PageScreenProps = {
  shareId: string | undefined;
  navigate: (route: AppRoute, replace?: boolean) => void;
  onApprovalsChanged: (() => void) | undefined;
  page: PageInfo | null;
  version: number | null;
  setVersion: Dispatch<SetStateAction<number | null>>;
  problem: string | null;
  load: () => Promise<void>;
  frame: RefObject<HTMLIFrameElement | null>;
  src: string | null;
  shown: boolean;
  setShown: Dispatch<SetStateAction<boolean>>;
  title: string;
  checking: PageShare | undefined;
  sharing: boolean;
  setSharing: Dispatch<SetStateAction<boolean>>;
};

type PageHeaderProps = {
  shareId: string | undefined;
  navigate: (route: AppRoute, replace?: boolean) => void;
  page: PageInfo | null;
  version: number | null;
  setVersion: Dispatch<SetStateAction<number | null>>;
  title: string;
  setSharing: Dispatch<SetStateAction<boolean>>;
};

function PageHeader({ shareId, navigate, page, version, setVersion, title, setSharing }: PageHeaderProps) {
  return (
    <header className="flex flex-none items-center gap-2 border-b border-[var(--line)] bg-[var(--bg)] px-2.5 py-1.5">
      <Button
        size="icon"
        variant="ghost"
        aria-label={shareId ? "Back to your inbox" : "All pages"}
        onClick={() => navigate({ view: shareId ? "inbox" : "pages" })}
      >
        <ArrowLeft size={16} />
      </Button>
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <h1 className="truncate text-[14px] font-semibold text-[var(--text)]">{title}</h1>
        {page && (
          <span className="lbl shrink-0 max-sm:hidden">by {page.is_owner ? "you" : page.owner_name}</span>
        )}
      </div>
      {page && (page.versions?.length ?? 0) > 1 && (
        <select
          aria-label="Version"
          className="version-select max-w-[190px] shrink-0 max-sm:w-[74px]"
          value={version ?? page.version}
          onChange={(e) => setVersion(Number(e.target.value))}
        >
          {page.versions!.map((v) => (
            <option key={v.version} value={v.version}>
              v{v.version} · {dateTime(v.created_at)}
            </option>
          ))}
        </select>
      )}
      {page?.is_owner && (
        <Button size="sm" variant="accent" onClick={() => setSharing(true)}>
          <Share2 size={13} />
          Share
        </Button>
      )}
    </header>
  );
}

function PageScreen({
  shareId,
  navigate,
  onApprovalsChanged,
  page,
  version,
  setVersion,
  problem,
  load,
  frame,
  src,
  shown,
  setShown,
  title,
  checking,
  sharing,
  setSharing,
}: PageScreenProps) {
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="page-view">
      <PageHeader
        shareId={shareId}
        navigate={navigate}
        page={page}
        version={version}
        setVersion={setVersion}
        title={title}
        setSharing={setSharing}
      />

      {checking && !problem && (
        <CheckBar
          page={page!}
          seen={shown}
          onDecided={() => {
            onApprovalsChanged?.();
            navigate({ view: "inbox" }, true);
          }}
        />
      )}
      {page?.store === false && page.saves && (
        <div className="lbl flex-none border-b border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-2">
          Saving on pages is turned off, so what people do on this page isn&apos;t kept or shown.
        </div>
      )}
      {page?.frozen && page.saves && page.store !== false && !page.archived && (
        <div className="lbl flex-none border-b border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-2">
          This page is kept as it is, so nothing more can be saved on it.
        </div>
      )}
      {page?.archived && (
        <div className="safe-note !m-2.5">This page is taken down. Only you can see it.</div>
      )}

      {problem ? (
        <div className="page-empty m-auto" role="alert">
          <h2>Can&apos;t open this page</h2>
          <p>{problem}</p>
        </div>
      ) : (
        <div className="relative min-h-0 flex-1 bg-white">
          {src && (
            <iframe
              key={src}
              ref={frame}
              src={src}
              title={title}
              data-testid="page-frame"
              sandbox="allow-scripts allow-forms"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full border-0"
              onLoad={() => setShown(true)}
            />
          )}
          {!shown && (
            <div className="lbl absolute inset-0 flex items-center justify-center gap-2 bg-[var(--bg)]">
              <Loader2 size={14} className="animate-spin" /> Opening page…
            </div>
          )}
        </div>
      )}

      {page?.is_owner && version !== null && (
        <PageShareDialog
          open={sharing}
          onOpenChange={setSharing}
          page={page}
          version={version}
          onChanged={load}
        />
      )}
    </div>
  );
}

export function PageView({
  pageId,
  shareId,
  navigate,
  onApprovalsChanged,
}: {
  pageId: string;
  shareId?: string;
  navigate: (route: AppRoute, replace?: boolean) => void;
  onApprovalsChanged?: () => void;
}) {
  const [page, setPage] = useState<PageInfo | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const next = await pagesApi.get(pageId, shareId);
      setPage(next);
      setVersion((v) => v ?? next.version);
      setProblem(null);
    } catch (err) {
      setProblem(
        err instanceof ApiError && err.status === 404
          ? shareId
            ? "This request was already decided, or it isn't yours to decide."
            : "This page doesn't exist, or it hasn't been shared with you."
          : words(err, "Could not open this page."),
      );
    }
  }, [pageId, shareId]);
  useEffect(() => void load(), [load]);
  const frame = useRef<HTMLIFrameElement>(null);
  usePageStore(frame, pageId, shareId, page?.store !== false, load);
  const [src, setSrc] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (version === null) return;
    let alive = true;
    setSrc(null);
    setShown(false);
    pagesApi
      .open(pageId, shareId ? { share_id: shareId } : { version })
      .then((address) => alive && setSrc(address))
      .catch((err) => alive && setProblem(words(err, "Could not open this page.")));
    return () => {
      alive = false;
    };
  }, [pageId, shareId, version]);
  const title = page?.versions?.find((v) => v.version === version)?.title ?? page?.title ?? "";
  const checking = page?.review;
  const [sharing, setSharing] = useState(false);
  return (
    <PageScreen
      shareId={shareId}
      navigate={navigate}
      onApprovalsChanged={onApprovalsChanged}
      page={page}
      version={version}
      setVersion={setVersion}
      problem={problem}
      load={load}
      frame={frame}
      src={src}
      shown={shown}
      setShown={setShown}
      title={title}
      checking={checking}
      sharing={sharing}
      setSharing={setSharing}
    />
  );
}

function CheckBar({ page, seen, onDecided }: { page: PageInfo; seen: boolean; onDecided: () => void }) {
  const share = page.review!;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const decide = async (allow: boolean) => {
    setBusy(true);
    try {
      await pagesApi.decide(share.share_id, {
        allow,
        reviewed_sha256: page.content_sha256,
        reason: note.trim(),
      });
      toast.success(allow ? `“${page.title}” is shared` : `“${page.title}” was not shared`);
      onDecided();
    } catch (err) {
      toast.error(words(err, "Could not record your decision."));
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Check this page"
      data-testid="page-check"
      className="flex flex-none flex-wrap items-center gap-x-4 gap-y-2.5 border-b border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3"
    >
      <div className="min-w-[min(260px,100%)] flex-1 text-[13px] leading-[1.5]">
        <strong>{share.requested_by_name}</strong> wants to share this page with{" "}
        <strong>{share.targets.map((t) => t.name).join(", ")}</strong>.
        {share.reason && <div className="text-[var(--soft)]">“{share.reason}”</div>}
        <div className="lbl">
          They will see everything on it, even if they can&apos;t open the data behind it.
          {page.saves &&
            page.store !== false &&
            " They can also save things on it, which everyone who opens it can see and change."}
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Input
          className="!w-[220px] max-sm:!w-full"
          aria-label="Note for the person who asked"
          placeholder="Add a note (optional)"
          maxLength={500}
          value={note}
          disabled={busy}
          onChange={(e) => setNote(e.target.value)}
        />
        <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>
          Decline
        </Button>
        <Button variant="accent" disabled={busy || !seen} onClick={() => void decide(true)}>
          Approve
        </Button>
      </div>
    </section>
  );
}
