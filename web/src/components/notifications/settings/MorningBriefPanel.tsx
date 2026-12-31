import {
  AlertTriangle,
  AtSign,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Loader2,
  Radar,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { notificationsApi, parseNotificationLink } from "@/lib/notifications/notifications-api";
import { type MorningBrief } from "@/lib/notifications/notification-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { dateTime } from "@/lib/format/times";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";

type MorningBriefPanelProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  onOpenSettings: () => void;
};

function SectionIcon({ id }: { id: string }) {
  switch (id) {
    case "waiting":
      return <ShieldCheck size={14} style={{ color: "var(--warn-ink)" }} />;
    case "alerts":
      return <AlertTriangle size={14} style={{ color: "var(--alert-ink)" }} />;
    case "mentions":
      return <AtSign size={14} style={{ color: "var(--accent-ink)" }} />;
    case "finished":
      return <CheckCircle2 size={14} style={{ color: "var(--ok)" }} />;
    case "monitors":
      return <Radar size={14} style={{ color: "var(--warn-ink)" }} />;
    case "today":
      return <CalendarClock size={14} style={{ color: "var(--muted-text)" }} />;
    default:
      return <Sun size={14} style={{ color: "var(--muted-text)" }} />;
  }
}

type MorningBriefSectionProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  onOpenSettings: () => void;
  brief: MorningBrief;
  loading: boolean;
  load: () => Promise<void>;
};

function MorningBriefSection({ navigate, onOpenSettings, brief, loading, load }: MorningBriefSectionProps) {
  return (
    <div data-testid="conclave-morning-brief">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[18px] py-4">
        <div className="min-w-0 flex-[1_1_220px]">
          <div className="mb-1 text-[15px] font-semibold text-[var(--text)] [overflow-wrap:anywhere]">
            {brief.headline}
          </div>
          <div className="lbl">
            Brief for {brief.date} · Covering activity since {dateTime(brief.since)}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={onOpenSettings}>
            <SlidersHorizontal size={12} />
            Schedule delivery
          </Button>
          <Button size="sm" variant="ghost" disabled={loading} onClick={() => void load()}>
            <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
            Refresh
          </Button>
        </div>
      </div>

      {brief.sections.length === 0 ? (
        <div className="empty-card">
          <Sun size={22} className="text-muted-foreground" />
          <strong>All clear for now</strong>
          <span className="lbl">
            Approvals waiting for you, alerts, unread mentions, finished work, and scheduled items will appear
            here as they arise.
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          {brief.sections.map((sec) => (
            <section
              key={sec.id}
              className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--card)]"
              aria-label={sec.title}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[13px] font-semibold">
                <span className="inline-flex items-center gap-[7px]">
                  <SectionIcon id={sec.id} />
                  {sec.title}
                </span>
                <Badge variant="secondary">{sec.total}</Badge>
              </div>
              <div className="flex flex-col" role="list">
                {sec.lines.map((line, idx) => (
                  <button
                    key={`${sec.id}-${idx}`}
                    type="button"
                    role="listitem"
                    className="flex w-full cursor-pointer items-center justify-between gap-2.5 border-0 border-b border-[var(--line)] bg-transparent px-3.5 py-2.5 text-left text-[13px] text-[var(--text)] last:border-b-0 hover:bg-[var(--hover)]"
                    onClick={() => navigate(parseNotificationLink(line.link))}
                  >
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{line.text}</span>
                    {line.at && <span className="lbl shrink-0">{dateTime(line.at)}</span>}
                    <ChevronRight size={14} className="text-muted-foreground shrink-0" />
                  </button>
                ))}
              </div>
              {sec.total > sec.lines.length && (
                <div className="lbl border-t border-[var(--line)] px-3.5 py-2">
                  Showing {sec.lines.length} of {sec.total} items
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export function MorningBriefPanel({ navigate, onOpenSettings }: MorningBriefPanelProps) {
  const [error, setError] = useState<string | null>(null);
  const [brief, setBrief] = useState<MorningBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await notificationsApi.brief();
      setBrief(data);
    } catch (err: any) {
      if (err?.status === 403 || err?.status === 404) {
        setError("You do not have access to view this morning brief.");
      } else {
        setError((err as Error).message || "Could not load your morning brief.");
      }
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (loading && !brief) {
    return (
      <div className="empty-card" aria-live="polite">
        <Loader2 size={18} className="animate-spin" />
        <span className="lbl">Building your morning brief…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="alert-box flex flex-wrap items-center justify-between gap-3" role="alert">
        <span>{error}</span>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!brief) return null;
  return (
    <MorningBriefSection
      navigate={navigate}
      onOpenSettings={onOpenSettings}
      brief={brief}
      loading={loading}
      load={load}
    />
  );
}
