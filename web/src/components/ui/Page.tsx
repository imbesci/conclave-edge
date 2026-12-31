import { ArrowLeft } from "lucide-react";
import { useContext, useRef, type KeyboardEvent, type ReactNode } from "react";

import { useFeatures } from "@/lib/account/feature-flags";
import { NavigateContext } from "@/lib/navigation/navigate-context";
import type { AppRoute } from "@/lib/navigation/route-types";
import { cn } from "@/lib/utils";

export type TabItem<T extends string = string> = { id: T; label: string; count?: number };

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
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (items.length === 0) return;
    const nextIdx =
      e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (idx + step + items.length) % items.length;
    const next = items[nextIdx];
    if (!next) return;
    refs.current[next.id]?.focus();
    onChange(next.id);
  };

  return (
    <div className="page-tabs" role="tablist" aria-label={label}>
      {items.map((t, idx) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            tabIndex={active ? 0 : -1}
            aria-selected={active}
            className={cn("page-tab", active && "on")}
            onKeyDown={(e) => onKeyDown(e, idx)}
            onClick={() => onChange(t.id)}
          >
            {t.label}
            {Boolean(t.count) && <span className="page-tab-count">{t.count!.toLocaleString()}</span>}
          </button>
        );
      })}
    </div>
  );
}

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
      { id: "workflows", label: "Workflows", route: { view: "workflows" }, flag: "workflows" },
      { id: "monitors", label: "Monitors", route: { view: "monitors" }, flag: "monitors" },
      { id: "skills", label: "Skills", route: { view: "skills" }, flag: "skills" },
    ],
  },
} satisfies Record<
  string,
  { title: string; tabs: { id: string; label: string; route: AppRoute; flag?: string }[] }
>;

export type HubTab = "inbox" | "notifications" | "digest" | "brief" | "workflows" | "monitors" | "skills";

type PageProps = {
  title?: ReactNode;
  back?: { label: string; onClick: () => void };
  meta?: ReactNode;
  hub?: HubTab;
  description?: ReactNode;
  actions?: ReactNode;
  tabs?: ReactNode;
  width?: "text" | "hub" | "full";
  testId?: string;
  busy?: boolean;
  children: ReactNode;
};

export function Page({
  title,
  back,
  meta,
  hub,
  description,
  actions,
  tabs,
  width,
  testId,
  busy,
  children,
}: PageProps) {
  const navigate = useContext(NavigateContext);
  const features = useFeatures();
  const group = hub ? Object.values(HUBS).find((h) => h.tabs.some((t) => t.id === hub)) : undefined;
  const visibleHubTabs = group ? group.tabs.filter((t) => !t.flag || features[t.flag] !== false) : [];
  const isInboxHub = hub === "inbox" || hub === "notifications" || hub === "digest" || hub === "brief";
  const resolvedWidth = width ?? (isInboxHub ? "hub" : "full");
  return (
    <div
      className="page-view"
      data-testid={testId}
      data-loading={busy === undefined ? undefined : String(busy)}
    >
      <div
        className={cn(
          "page-inner",
          resolvedWidth === "text" && "is-text",
          resolvedWidth === "hub" && "is-hub",
        )}
      >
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
        <div className={cn("page-body", resolvedWidth === "text" && "is-text")}>{children}</div>
      </div>
    </div>
  );
}
