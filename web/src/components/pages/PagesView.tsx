import { AppWindow, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { audienceWords, pagesApi, type PageInfo } from "@/lib/pages/pages-api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { dateTime } from "@/lib/format/times";
import { Page, Tabs } from "../ui/Page";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";

type Tab = "mine" | "others";

export function PagesView({ navigate }: { navigate: (route: AppRoute, replace?: boolean) => void }) {
  const [pages, setPages] = useState<PageInfo[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("mine");
  const [query, setQuery] = useState("");

  const load = useCallback(() => {
    setProblem(null);
    pagesApi
      .list()
      .then(setPages)
      .catch((err) => setProblem((err as Error).message || "Could not load pages."));
  }, []);
  useEffect(load, [load]);

  const mine = useMemo(() => (pages ?? []).filter((p) => p.is_owner), [pages]);
  const others = useMemo(() => (pages ?? []).filter((p) => !p.is_owner), [pages]);
  const q = query.trim().toLowerCase();
  const shown = (tab === "mine" ? mine : others).filter(
    (p) => !q || `${p.title} ${p.description} ${p.owner_name}`.toLowerCase().includes(q),
  );

  return (
    <Page
      title="Pages"
      testId="pages-directory"
      busy={!pages && !problem}
      tabs={
        <Tabs
          label="Pages"
          value={tab}
          onChange={setTab}
          items={[
            { id: "mine", label: "Yours", count: mine.length },
            { id: "others", label: "From others", count: others.length },
          ]}
        />
      }
    >
      <div className="page-filters">
        <div className="page-search">
          <Search size={14} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages"
            aria-label="Search pages"
          />
        </div>
      </div>
      {problem && (
        <div className="alert-box flex items-center justify-between gap-3" role="alert">
          {problem}
          <Button size="sm" onClick={load}>
            Retry
          </Button>
        </div>
      )}
      {!pages && !problem && <CardGridSkeleton count={3} />}
      {pages && shown.length === 0 && (
        <EmptyState
          icon={<AppWindow size={20} />}
          title={q ? "No pages match" : tab === "mine" ? "No pages yet" : "Nothing shared with you yet"}
          description={
            !q && tab === "mine"
              ? "Ask in any chat for a page, such as “Build a page that compares our three lenders”."
              : undefined
          }
        />
      )}
      {shown.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(270px,100%),1fr))] gap-3.5">
          {shown.map((p) => (
            <button
              key={p.page_id}
              type="button"
              className="flex cursor-pointer flex-col gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--card)] p-4 text-left transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--hover)]"
              onClick={() => navigate({ view: "page", pageId: p.page_id })}
            >
              <strong className="text-[14px] [overflow-wrap:anywhere]">{p.title}</strong>
              {p.description && (
                <span className="line-clamp-2 text-[13px] leading-[1.45] text-[var(--soft)]">
                  {p.description}
                </span>
              )}
              <span className="lbl mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
                <span>{p.is_owner ? audienceWords(p) : p.owner_name}</span>
                <span>{dateTime(p.updated_at)}</span>
                {p.archived && <Badge variant="outline">Taken down</Badge>}
                {p.share_state === "pending" && <Badge variant="warning">Waiting for approval</Badge>}
                {p.share_state === "approved" && <Badge variant="success">Shared</Badge>}
              </span>
            </button>
          ))}
        </div>
      )}
    </Page>
  );
}
