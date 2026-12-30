import { AtSign, CircleHelp, ListChecks, ShieldCheck, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { api, getCachedInbox, getCacheEpoch, setCachedInbox, type InboxData, type Space } from "@/lib/api";
import type { AppRoute } from "@/lib/router";
import { preview } from "@/lib/utils";
import { useVisibleInterval } from "@/lib/visibility-poll";
import { ago } from "@/lib/widgets";

type Item = { key: string; icon: LucideIcon; text: string; where?: string | null; route: AppRoute };

const SHOWN = 5;

/** What waits for this person, the most pressing first. Deciding is done in the inbox. */
export function waitingFor(d: InboxData): Item[] {
  const inbox: AppRoute = { view: "inbox" };
  const reviews: [unknown[] | undefined, string, string][] = [
    [d.page_shares, "page to check before it is shared", "pages to check before they are shared"],
    [d.feature_requests, "feature change to decide", "feature changes to decide"],
    [d.calculator_promotions, "calculator to review", "calculators to review"],
    [[...(d.memory_change_requests ?? []), ...(d.memory_shares_pending ?? [])], "memory change to review", "memory changes to review"],
  ];
  return [
    ...d.approvals.map((a): Item => ({
      key: a.approval_id, icon: ShieldCheck, text: `Approve ${a.tool.replace(/^.*\./, "").replace(/_/g, " ")}`, where: a.space_name,
      route: { view: "inbox", approvalId: a.approval_id },
    })),
    ...(d.questions ?? []).filter((q) => q.status === "pending").map((q): Item => ({
      key: q.question_id, icon: CircleHelp, text: preview(q.spec.question, 120), where: q.space_name, route: inbox,
    })),
    ...reviews.flatMap(([list, one, many]): Item[] =>
      list?.length ? [{ key: one, icon: ListChecks, text: `${list.length} ${list.length === 1 ? one : many}`, route: inbox }] : []),
    ...d.mentions.map((m): Item => ({
      key: m.message_id, icon: AtSign, text: `${m.author_name}: ${preview(m.text, 100)}`, where: m.space_name,
      route: { view: "space", spaceId: m.space_id, messageId: m.message_id },
    })),
  ];
}

export function InboxWidget({ navigate }: { navigate: (route: AppRoute) => void }) {
  const [data, setData] = useState<InboxData | undefined>(() => getCachedInbox());
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const epoch = getCacheEpoch();
    try {
      const fresh = await api.inbox();
      setCachedInbox(fresh, epoch);
      setData(fresh);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => void load(), [load]);
  useVisibleInterval(load, 60_000);
  if (!data) return <p className="widget-note">{failed ? "Couldn't load your inbox. It is tried again in a minute." : "Loading…"}</p>;
  const items = waitingFor(data);
  if (!items.length) return <p className="widget-note">Nothing is waiting for you.</p>;
  return (
    <div className="widget-list">
      {items.slice(0, SHOWN).map((item) => (
        <button key={item.key} type="button" onClick={() => navigate(item.route)}>
          <item.icon size={14} />
          <span>{item.text}</span>
          {item.where && <small>{item.where}</small>}
        </button>
      ))}
      {items.length > SHOWN && (
        <button type="button" className="is-more" onClick={() => navigate({ view: "inbox" })}>
          {items.length - SHOWN} more in your inbox
        </button>
      )}
    </div>
  );
}

const STATE: Partial<Record<NonNullable<Space["activity_state"]>, string>> = { working: "Working", needs_input: "Needs you" };

export function RecentWidget({ spaces, navigate }: { spaces: Space[]; navigate: (route: AppRoute) => void }) {
  const recent = spaces
    .filter((s) => s.member && !s.archived_at)
    .sort((a, b) => String(b.last_activity_at ?? "").localeCompare(String(a.last_activity_at ?? "")))
    .slice(0, SHOWN);
  if (!recent.length) return <p className="widget-note">No chats yet. Ask something above to start one.</p>;
  return (
    <div className="widget-list">
      {recent.map((s) => (
        <button key={s.space_id} type="button" onClick={() => navigate({ view: "space", spaceId: s.space_id })}>
          <span>{s.name}</span>
          <small>{STATE[s.activity_state ?? "idle"] ?? (s.last_activity_at ? ago(s.last_activity_at) : "")}</small>
        </button>
      ))}
    </div>
  );
}
