import { ArrowLeft } from "lucide-react";
import { useContext, type ReactNode } from "react";

import { useFeatures } from "@/lib/feature-flags";
import { NavigateContext } from "@/lib/navigate-context";
import type { AppRoute } from "@/lib/router";
import { cn } from "@/lib/utils";

export type TabItem<T extends string = string> = { id: T; label: string; count?: number };

/** The tabs of a page: words on a line, the open one underlined. */
export function Tabs<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="page-tabs" role="tablist" aria-label={label}>
      {items.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={t.id === value}
          className={cn("page-tab", t.id === value && "on")}
          onClick={() => onChange(t.id)}
        >
          {t.label}
          {Boolean(t.count) && <span className="page-tab-count">{t.count!.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  );
}

/** Pages that belong together: one title, one set of tabs. */
const HUBS = {
  inbox: {
    title: "Inbox",
    tabs: [
      { id: "inbox", label: "For you", route: { view: "inbox" } },
      { id: "notifications", label: "Activity", route: { view: "notifications", tab: "list" } },
      { id: "digest", label: "Digest", route: { view: "digest" }, flag: "digest" },
      { id: "brief", label: "Morning brief", route: { view: "notifications", tab: "brief" }, flag: "digest" },
    ],
  },
  automations: {
    title: "Automations",
    tabs: [
      { id: "workflows", label: "Workflows", route: { view: "workflows" }, flag: "automations.workflows" },
      { id: "monitors", label: "Monitors", route: { view: "monitors" }, flag: "automations.monitors" },
      { id: "skills", label: "Skills", route: { view: "skills" }, flag: "automations.skills" },
    ],
  },
} satisfies Record<string, { title: string; tabs: { id: string; label: string; route: AppRoute; flag?: string }[] }>;

export type HubTab = "inbox" | "notifications" | "digest" | "brief" | "workflows" | "monitors" | "skills";

type PageProps = {
  /** Usually words. A page whose name can be changed in place passes the box to type it in. */
  title?: ReactNode;
  /** Where a detail page came from, shown above its title. */
  back?: { label: string; onClick: () => void };
  /** One quiet line under the title: state, owner, dates. */
  meta?: ReactNode;
  /** The tab this page is, when it shares its title and tabs with others. */
  hub?: HubTab;
  /** One short sentence. Leave it out when the title says it. */
  description?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  /** "text" keeps forms and reading at a comfortable width; the title stays where it is on every page. */
  width?: "text" | "full";
  testId?: string;
  busy?: boolean;
  children: ReactNode;
};

/** Every page of the app: the same title, the same place for actions and tabs, the same edges. */
export function Page({ title, back, meta, hub, description, actions, tabs, width = "full", testId, busy, children }: PageProps) {
  const navigate = useContext(NavigateContext);
  const features = useFeatures();
  const group = hub ? Object.values(HUBS).find((h) => h.tabs.some((t) => t.id === hub)) : undefined;
  const visibleHubTabs = group ? group.tabs.filter((t) => !t.flag || features[t.flag] !== false) : [];
  return (
    <div className="page-view" data-testid={testId} data-loading={busy === undefined ? undefined : String(busy)}>
      <div className={cn("page-inner", width === "text" && "is-text")}>
        <header className="page-head">
          {back && (
            <button type="button" className="page-back" onClick={back.onClick}>
              <ArrowLeft size={14} />
              <span className="truncate">{back.label}</span>
            </button>
          )}
          <div className="page-head-row">
            <h1>{title ?? group?.title}</h1>
            {actions && <div className="page-actions">{actions}</div>}
          </div>
          {meta && <div className="page-meta">{meta}</div>}
          {description && <p className="page-desc">{description}</p>}
          {group ? (
            <Tabs
              label={group.title}
              items={visibleHubTabs as TabItem[]}
              value={hub!}
              onChange={(id) => navigate(visibleHubTabs.find((t) => t.id === id)!.route)}
            />
          ) : (
            tabs
          )}
        </header>
        <div className={cn("page-body", width === "text" && "is-text")}>{children}</div>
      </div>
    </div>
  );
}
