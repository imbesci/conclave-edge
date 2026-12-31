import { AppWindow, Check, Link2 } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { toast } from "sonner";

import { useFeature } from "@/lib/feature-flags";
import { NavigateContext } from "@/lib/navigate-context";
import { audienceWords, pageLink, pagesApi, type PageInfo } from "@/lib/pages";
import { Button } from "../ui/primitives";

/** The pages an answer published. One this person can't open, or that was taken down, isn't shown. */
export function PageCards({ pages }: { pages: unknown }) {
  const on = useFeature("pages");
  if (!on || !Array.isArray(pages)) return null;
  const ids = pages.map((p) => (p as { page_id?: unknown } | null)?.page_id).filter((id): id is string => typeof id === "string");
  return ids.map((id) => <PageCard key={id} pageId={id} />);
}

function PageCard({ pageId }: { pageId: string }) {
  const navigate = useContext(NavigateContext);
  const [page, setPage] = useState<PageInfo | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    pagesApi
      .get(pageId)
      .then((p) => alive && setPage(p.archived ? null : p))
      .catch(() => alive && setPage(null));
    return () => {
      alive = false;
    };
  }, [pageId]);

  if (!page) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pageLink(pageId));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy the link.");
    }
  };

  return (
    <div
      data-testid="page-card"
      className="mt-2.5 flex max-w-[520px] items-center gap-1 rounded-[12px] border border-[var(--line)] bg-[var(--card)] pr-2.5 transition-colors hover:border-[var(--line-strong)]"
    >
      <a
        href={`/a/${encodeURIComponent(pageId)}`}
        aria-label={`Open ${page.title}`}
        className="flex min-w-0 flex-1 items-center gap-3 p-3 text-[var(--text)] no-underline"
        onClick={(e) => {
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          navigate({ view: "page", pageId });
        }}
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[9px] bg-[var(--accent-bg)] text-[var(--accent-ink)]">
          <AppWindow size={17} aria-hidden />
        </span>
        <span className="flex min-w-0 flex-col">
          <strong className="truncate text-[14px]">{page.title}</strong>
          <span className="lbl truncate">Page · {page.via === "shared" ? "Shared with you" : audienceWords(page)}</span>
        </span>
      </a>
      <Button size="sm" variant="ghost" onClick={() => void copy()}>
        {copied ? <Check size={13} /> : <Link2 size={13} />}
        {copied ? "Copied" : "Copy link"}
      </Button>
    </div>
  );
}
