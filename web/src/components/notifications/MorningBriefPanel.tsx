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

import {
  notificationsApi,
  parseNotificationLink,
  type MorningBrief,
} from "@/lib/notifications";
import type { AppRoute } from "@/lib/router";
import { dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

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

export function MorningBriefPanel({
  navigate,
  onOpenSettings,
}: MorningBriefPanelProps) {
  const [brief, setBrief] = useState<MorningBrief | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
      <div className="alert-box" role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span>{error}</span>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }

  if (!brief) return null;

  return (
    <div data-testid="conclave-morning-brief">
      <div className="ntf-brief-banner">
        <div style={{ minWidth: 0, flex: "1 1 220px" }}>
          <div className="ntf-brief-headline">{brief.headline}</div>
          <div className="lbl">
            Brief for {brief.date} · Covering activity since {dateTime(brief.since)}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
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
            Approvals waiting for you, alerts, unread mentions, finished work, and scheduled items
            will appear here as they arise.
          </span>
        </div>
      ) : (
        <div className="ntf-brief-sections">
          {brief.sections.map((sec) => (
            <section key={sec.id} className="ntf-brief-sec" aria-label={sec.title}>
              <div className="ntf-brief-sec-head">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                  <SectionIcon id={sec.id} />
                  {sec.title}
                </span>
                <Badge variant="secondary">{sec.total}</Badge>
              </div>
              <div className="ntf-brief-lines" role="list">
                {sec.lines.map((line, idx) => (
                  <button
                    key={`${sec.id}-${idx}`}
                    type="button"
                    role="listitem"
                    className="ntf-brief-line"
                    onClick={() => navigate(parseNotificationLink(line.link))}
                  >
                    <span className="ntf-brief-line-text">{line.text}</span>
                    {line.at && (
                      <span className="lbl" style={{ flexShrink: 0 }}>
                        {dateTime(line.at)}
                      </span>
                    )}
                    <ChevronRight size={14} className="text-muted-foreground shrink-0" />
                  </button>
                ))}
              </div>
              {sec.total > sec.lines.length && (
                <div className="lbl" style={{ padding: "8px 14px", borderTop: "1px solid var(--line)" }}>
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
