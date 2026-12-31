import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellOff,
  Loader2,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Share2,
  Trash2,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ApiError, type Person, type Space } from "@/lib/api";
import { startVisibleInterval } from "@/lib/visibility-poll";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import type { FeatureViewProps } from "@/lib/features";
import {
  changeSourceLabel,
  formatChecksEstimate,
  formatDateTime,
  formatShortTime,
  invalidateSpaceMonitors,
  type MonitorHistorySeries,
  monitorsApi,
  stateLabel,
  triggerLabel,
  type MonitorAction,
  type MonitorDetail,
  type MonitorReading,
  type MonitorSummary,
} from "@/lib/monitors";
import { cn } from "@/lib/utils";
import { Menu, MenuItem } from "../ui/Menu";
import { Page } from "../ui/Page";
import { Badge, Button, Input } from "../ui/primitives";
import { closeEvidencePanel, EvidenceLink } from "../viewers/EvidenceViewer";
import { MonitorChart } from "./MonitorChart";
import { MonitorFormModal } from "./MonitorFormModal";
import { Banner, MonitorDialog, SectionCard } from "./ui";
import type { AppRoute } from "@/lib/router";

const CHECK_STATUS: Record<
  string,
  { variant: "success" | "warning" | "destructive" | "accent" | "secondary"; label: string }
> = {
  ok: { variant: "success", label: "Checked" },
  attention: { variant: "warning", label: "Needs attention" },
  failed: { variant: "destructive", label: "Failed" },
  running: { variant: "accent", label: "Checking…" },
};

type UseMonitorDetailOptions = {
  monitorId: string;
  navigate: (route: AppRoute, replace?: boolean) => void;
  onNotificationsChanged: (() => void) | undefined;
  detail: MonitorDetail | null;
  setDetail: Dispatch<SetStateAction<MonitorDetail | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setMissing: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
};

function useMonitorDetail({
  monitorId,
  navigate,
  onNotificationsChanged,
  detail,
  setDetail,
  setLoading,
  setMissing,
  setError,
}: UseMonitorDetailOptions) {
  const load = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError("");
        setMissing(false);
      }
      try {
        setDetail(await monitorsApi.get(monitorId));
        setMissing(false);
        setError("");
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setMissing(true);
          setDetail(null);
        } else {
          setError((err as Error).message || "Could not load this monitor.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [monitorId],
  );
  useEffect(() => {
    void load(false);
  }, [load]);
  useEffect(() => {
    if (!detail?.checking) return;
    return startVisibleInterval(() => void load(true), 3000);
  }, [detail?.checking, load]);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (editOpen || confirmDelete) closeEvidencePanel();
  }, [editOpen, confirmDelete]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const runAction = async (action: MonitorAction, successMsg: string) => {
    if (!detail) return;
    setBusyAction(action);
    try {
      await monitorsApi.act(detail.monitor_id, action);
      invalidateSpaceMonitors(detail.space_id);
      toast.success(successMsg);
      if (action === "confirm" || action === "resume" || action === "pause") onNotificationsChanged?.();
      await load(true);
    } catch (err) {
      toast.error((err as Error).message || "Action failed.");
    } finally {
      setBusyAction(null);
    }
  };
  const handleDelete = async () => {
    if (!detail) return;
    setBusyAction("delete");
    try {
      await monitorsApi.remove(detail.monitor_id);
      invalidateSpaceMonitors(detail.space_id);
      toast.success("Monitor deleted");
      onNotificationsChanged?.();
      navigate({ view: "monitors" });
    } catch (err) {
      toast.error((err as Error).message || "Could not delete monitor.");
      setBusyAction(null);
    }
  };
  const latestByCell = useMemo(
    () => new Map<string, MonitorReading>((detail?.latest ?? []).map((r) => [`${r.subject}|${r.figure}`, r])),
    [detail?.latest],
  );
  const historyByCell = useMemo(
    () => new Map((detail?.history ?? []).map((h) => [`${h.subject}|${h.figure}`, h])),
    [detail?.history],
  );
  return {
    load,
    editOpen,
    setEditOpen,
    confirmDelete,
    setConfirmDelete,
    busyAction,
    runAction,
    handleDelete,
    latestByCell,
    historyByCell,
  };
}

type MonitorUnavailableProps = { navigate: (route: AppRoute, replace?: boolean) => void };

function MonitorUnavailable({ navigate }: MonitorUnavailableProps) {
  return (
    <div className="page-view">
      <div className="page-inner">
        <div className="page-empty">
          <Radar size={22} />
          <h2>This monitor isn&apos;t available</h2>
          <p>
            It may have been deleted, or you no longer have access to the space or material it was created
            from.
          </p>
          <Button variant="outline" onClick={() => navigate({ view: "monitors" })}>
            <ArrowLeft size={14} /> Back to monitors
          </Button>
        </div>
      </div>
    </div>
  );
}

type MonitorNotFoundProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  error: string;
  load: (silent?: boolean) => Promise<void>;
};

function MonitorNotFound({ navigate, error, load }: MonitorNotFoundProps) {
  return (
    <div className="page-view">
      <div className="page-inner">
        <div className="flex items-center gap-2 flex-wrap min-w-0 max-w-full mb-3">
          <Button size="sm" variant="ghost" onClick={() => navigate({ view: "monitors" })}>
            <ArrowLeft size={14} /> Monitors
          </Button>
        </div>
        <div className="alert-box flex items-center justify-between gap-3 flex-wrap" role="alert">
          <span>{error || "Could not load this monitor."}</span>
          <Button size="sm" variant="outline" onClick={() => void load(false)}>
            Retry
          </Button>
        </div>
      </div>
    </div>
  );
}

function buildRuleMetadata(detail: MonitorDetail) {
  const ruleMetadata: [string, string][] = [
    [
      "Schedule",
      `${detail.schedule_text || "Only on changes"}${detail.schedule.timezone && detail.schedule_text ? ` (${detail.schedule.timezone})` : ""}`,
    ],
    [
      "Also checks on changes",
      detail.on_changes.length > 0 ? detail.on_changes.map(changeSourceLabel).join(", ") : "None",
    ],
    ["Next check", detail.next_check_at ? formatDateTime(detail.next_check_at) : "—"],
    [
      "Who is told",
      `${detail.tell === "everyone" ? `Everyone in ${detail.space_name}` : detail.tell_people.map((p) => p.name).join(", ") || detail.created_by_name}${detail.post_in_room ? " · also posts in room" : ""}`,
    ],
  ];
  return ruleMetadata;
}

type MonitorStateBadgeProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: MonitorDetail;
};

function MonitorStateBadge({ navigate, detail }: MonitorStateBadgeProps) {
  return (
    <>
      <span
        className={cn(
          "state",
          detail.breaches > 0
            ? "is-bad"
            : detail.state === "attention"
              ? "is-warn"
              : detail.state === "watching" && "is-ok",
        )}
      >
        {detail.checking
          ? "Checking now"
          : detail.breaches > 0
            ? `${detail.breaches} ${detail.breaches === 1 ? "breach" : "breaches"}`
            : stateLabel(detail.state)}
      </span>
      <button
        type="button"
        className="page-meta-link truncate"
        onClick={() => navigate({ view: "space", spaceId: detail.space_id })}
      >
        {detail.space_name}
      </button>
      <span>{formatChecksEstimate(detail.checks_per_month, detail.on_changes)}</span>
    </>
  );
}

type MonitorOptionsMenuProps = {
  detail: MonitorDetail;
  load: (silent?: boolean) => Promise<void>;
  setEditOpen: Dispatch<SetStateAction<boolean>>;
  setConfirmDelete: Dispatch<SetStateAction<boolean>>;
  busyAction: string | null;
  runAction: (action: MonitorAction, successMsg: string) => Promise<void>;
  isCreator: boolean;
  isFollowing: boolean;
  canTakeOver: boolean;
  canCheckNow: boolean;
};

function MonitorOptionsMenu({
  detail,
  load,
  setEditOpen,
  setConfirmDelete,
  busyAction,
  runAction,
  isCreator,
  isFollowing,
  canTakeOver,
  canCheckNow,
}: MonitorOptionsMenuProps) {
  return (
    <>
      {detail.state === "confirm" && isCreator && (
        <Button
          variant="accent"
          disabled={busyAction !== null}
          onClick={() => void runAction("confirm", "Monitor started")}
        >
          Start monitor
        </Button>
      )}
      {detail.can_edit &&
        detail.figures.length > 0 &&
        detail.state !== "confirm" &&
        detail.state !== "paused" && (
          <Button
            variant="outline"
            disabled={!canCheckNow || busyAction !== null}
            title={
              detail.at_daily_limit
                ? `Daily limit of ${detail.daily_limit} checks reached`
                : detail.checking
                  ? "A check is already running"
                  : "Run a check right now"
            }
            onClick={() => void runAction("check", "Check started")}
          >
            {busyAction === "check" && <Loader2 size={13} className="animate-spin" />}
            Check now
          </Button>
        )}
      {detail.can_edit && (detail.state === "watching" || detail.state === "attention") && (
        <Button
          variant="outline"
          disabled={busyAction !== null}
          onClick={() => void runAction("pause", "Monitor paused")}
        >
          Pause
        </Button>
      )}
      {(detail.can_edit || canTakeOver) && detail.state === "paused" && (
        <Button
          variant="accent"
          disabled={busyAction !== null}
          onClick={() => void runAction("resume", "Monitor resumed")}
        >
          {canTakeOver ? "Take over & resume" : "Resume"}
        </Button>
      )}
      {detail.can_edit && (
        <Button variant="outline" onClick={() => setEditOpen(true)}>
          Edit
        </Button>
      )}
      <Menu label="More for this monitor" align="end" triggerClassName="head-icon-btn">
        {detail.tell === "people" && (
          <MenuItem
            icon={isFollowing ? <BellOff size={14} /> : <Bell size={14} />}
            disabled={busyAction !== null}
            onClick={() =>
              void runAction(
                isFollowing ? "unfollow" : "follow",
                isFollowing ? "You will no longer be notified" : "You will now be notified",
              )
            }
          >
            {isFollowing ? "Mute alerts" : "Notify me"}
          </MenuItem>
        )}
        <MenuItem icon={<RefreshCw size={14} />} onClick={() => void load(true)}>
          Refresh
        </MenuItem>
        {detail.can_edit && (
          <MenuItem
            icon={<Trash2 size={14} />}
            aria-label="Delete monitor"
            onClick={() => setConfirmDelete(true)}
          >
            Delete
          </MenuItem>
        )}
      </Menu>
    </>
  );
}

type StoppedMonitorBannerProps = {
  detail: MonitorDetail;
  busyAction: string | null;
  runAction: (action: MonitorAction, successMsg: string) => Promise<void>;
  isCreator: boolean;
};

function StoppedMonitorBanner({ detail, busyAction, runAction, isCreator }: StoppedMonitorBannerProps) {
  return (
    <Banner
      tone="info"
      role="status"
      action={
        isCreator && (
          <Button
            size="sm"
            variant="accent"
            disabled={busyAction !== null}
            onClick={() => void runAction("confirm", "Monitor started")}
          >
            <Play size={13} /> Start monitor
          </Button>
        )
      }
    >
      This monitor was drafted during a conversation and hasn&apos;t started checking yet.
      {isCreator
        ? " Review its rules below and press Start monitor when you're ready."
        : ` Only ${detail.created_by_name} can start it.`}
    </Banner>
  );
}

type LastCheckFailedBannerProps = { detail: MonitorDetail; setEditOpen: Dispatch<SetStateAction<boolean>> };

function LastCheckFailedBanner({ detail, setEditOpen }: LastCheckFailedBannerProps) {
  return (
    <Banner
      tone="warn"
      role="alert"
      action={
        detail.can_edit && (
          <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
            Adjust monitor
          </Button>
        )
      }
    >
      <AlertTriangle size={15} className="shrink-0" />
      <span>{detail.state_reason}</span>
    </Banner>
  );
}

type MissingFiguresBannerProps = {
  detail: MonitorDetail;
  busyAction: string | null;
  runAction: (action: MonitorAction, successMsg: string) => Promise<void>;
  canTakeOver: boolean;
};

function MissingFiguresBanner({ detail, busyAction, runAction, canTakeOver }: MissingFiguresBannerProps) {
  return (
    <Banner
      tone="warn"
      role="status"
      action={
        (detail.can_edit || canTakeOver) && (
          <Button
            size="sm"
            variant="accent"
            disabled={busyAction !== null}
            onClick={() => void runAction("resume", "Monitor resumed")}
          >
            {canTakeOver ? "Take over & resume" : "Resume"}
          </Button>
        )
      }
    >
      {detail.state_reason}
    </Banner>
  );
}

type NewMonitorBannerProps = {
  busyAction: string | null;
  runAction: (action: MonitorAction, successMsg: string) => Promise<void>;
};

function NewMonitorBanner({ busyAction, runAction }: NewMonitorBannerProps) {
  return (
    <Banner
      tone="info"
      action={
        <Button
          size="sm"
          variant="outline"
          disabled={busyAction !== null}
          onClick={() => void runAction("share", "Monitor shared with newer room members")}
        >
          <Share2 size={13} /> Share with newer members
        </Button>
      }
    >
      People who joined this private room later can&apos;t see this monitor yet. Sharing it lets them follow
      future checks while keeping older readings private.
    </Banner>
  );
}

type WatchlistOverviewProps = {
  detail: MonitorDetail;
  latestByCell: Map<string, MonitorReading>;
  focusChart: (cellKey: string) => void;
};

function WatchlistOverview({ detail, latestByCell, focusChart }: WatchlistOverviewProps) {
  return (
    <SectionCard
      title="Watchlist overview"
      ariaLabel="Watchlist table"
      right={
        <span className="lbl">
          {detail.subjects.length} subjects &middot; {detail.figures.length}{" "}
          {detail.figures.length === 1 ? "figure" : "figures"}
        </span>
      }
    >
      <div className="overflow-x-auto rounded-[9px] border border-[var(--line)]">
        <table className="mon-matrix w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className="bg-[var(--surface-subtle)] px-3 py-2.5 text-left align-top text-xs font-semibold text-[var(--muted-text)] whitespace-nowrap border-b border-[var(--line)]">
                Subject
              </th>
              {detail.figures.map((f) => (
                <th
                  key={f.id}
                  className="bg-[var(--surface-subtle)] px-3 py-2.5 text-left align-top text-xs font-semibold text-[var(--muted-text)] whitespace-nowrap border-b border-[var(--line)]"
                >
                  <div>{f.name}</div>
                  {f.note && <div className="font-normal text-[11px] text-[var(--muted-text)]">{f.note}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&_tr:last-child_td]:border-b-0">
            {detail.subjects.map((s) => (
              <tr key={s.id}>
                <td className="sticky left-0 max-w-[160px] truncate whitespace-nowrap border-b border-[var(--line)] bg-[var(--card)] px-3 py-2.5 align-top font-semibold text-[var(--text)]">
                  {s.name}
                </td>
                {detail.figures.map((f) => {
                  const cellKey = `${s.id}|${f.id}`;
                  const r = latestByCell.get(cellKey);
                  const breached = Boolean(r && r.breached.length > 0);
                  return (
                    <td
                      key={f.id}
                      className={cn(
                        "cursor-pointer border-b border-[var(--line)] px-3 py-2.5 text-left align-top",
                        breached && "bg-[var(--alert-bg)]",
                      )}
                      onClick={() => focusChart(cellKey)}
                    >
                      {r && r.status === "value" ? (
                        <>
                          <div
                            className={cn(
                              "text-sm font-[650] tabular-nums",
                              breached ? "text-[var(--alert-ink)]" : "text-[var(--text)]",
                            )}
                          >
                            {r.shown}
                          </div>
                          <div className="mt-0.5 text-[11.5px] text-[var(--muted-text)]">
                            {r.as_of_text || formatShortTime(r.checked_at)}
                          </div>
                          {breached && (
                            <div className="mt-1">
                              <Badge variant="destructive">Breached</Badge>
                            </div>
                          )}
                          {r.newer_problem && (
                            <div className="mt-0.5 text-[11.5px] text-[var(--warn-ink)]">
                              Latest check unconfirmed
                            </div>
                          )}
                          {r.evidence && (
                            <div className="mt-[5px]">
                              <EvidenceLink evidence={r.evidence} context={{ spaceId: detail.space_id }} />
                            </div>
                          )}
                        </>
                      ) : r ? (
                        <>
                          <div className="lbl">Not available</div>
                          {r.problem && (
                            <div className="mt-0.5 text-[11.5px] text-[var(--muted-text)]">{r.problem}</div>
                          )}
                        </>
                      ) : (
                        <span className="lbl">
                          {detail.checking ? "Checking…" : "Waiting for first check"}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

type FigureCardsProps = {
  detail: MonitorDetail;
  latestByCell: Map<string, MonitorReading>;
  historyByCell: Map<string, MonitorHistorySeries>;
  conditionTextById: Map<string, string>;
  focusedCell: string | null;
};

function FigureCards({
  detail,
  latestByCell,
  historyByCell,
  conditionTextById,
  focusedCell,
}: FigureCardsProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(310px,100%),1fr))] max-sm:grid-cols-1 gap-3">
      {detail.subjects.flatMap((s) =>
        detail.figures.map((f) => {
          const cellKey = `${s.id}|${f.id}`;
          const r = latestByCell.get(cellKey);
          const hist = historyByCell.get(cellKey);
          const breached = Boolean(r && r.breached.length > 0);
          return (
            <article
              key={cellKey}
              id={`mon-cell-${cellKey}`}
              className={cn(
                "bg-[var(--card)] border border-[var(--line)] rounded-xl p-[15px] shadow-[var(--shadow-card)] min-w-0",
                breached && "border-[var(--alert-line)]",
                focusedCell === cellKey && "shadow-[0_0_0_2px_var(--ring)]",
              )}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold text-[var(--muted-text)] [overflow-wrap:anywhere]">
                    {s.name}
                  </div>
                  <div className="mt-px text-[14.5px] font-semibold text-[var(--text)] [overflow-wrap:anywhere]">
                    {f.name}
                  </div>
                  {f.note && <div className="lbl mt-0.5">{f.note}</div>}
                </div>
                <div
                  className={cn(
                    "text-2xl font-bold tracking-[-0.02em] tabular-nums leading-[1.15] text-right shrink-0",
                    breached ? "text-[var(--alert-ink)]" : "text-[var(--text)]",
                  )}
                >
                  {r && r.status === "value" ? r.shown : "—"}
                </div>
              </div>

              {breached && r && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {r.breached.map((cid) => (
                    <Badge key={cid} variant="destructive">
                      {conditionTextById.get(cid) ?? "Condition breached"}
                    </Badge>
                  ))}
                </div>
              )}

              <div className="mt-2 flex items-center justify-between gap-2 flex-wrap text-xs text-[var(--muted-text)]">
                <span>
                  {r && r.status === "value"
                    ? r.as_of_text
                      ? `As of ${r.as_of_text} · checked ${formatShortTime(r.checked_at)}`
                      : `Checked ${formatShortTime(r.checked_at)}`
                    : detail.checking
                      ? "Looking up current figure…"
                      : "No confirmed reading yet"}
                </span>
                {r?.evidence && <EvidenceLink evidence={r.evidence} context={{ spaceId: detail.space_id }} />}
              </div>

              {r && r.status !== "value" && r.problem && (
                <div className="mt-1.5 text-[12.5px] text-[var(--warn-ink)] [overflow-wrap:anywhere]">
                  {r.problem}
                </div>
              )}
              {r?.newer_problem && (
                <div className="mt-1.5 text-[12.5px] text-[var(--warn-ink)] [overflow-wrap:anywhere]">
                  Newer check ({formatShortTime(r.tried_at)}): {r.newer_problem}
                </div>
              )}

              {hist && <MonitorChart series={hist} currency={r?.currency ?? null} />}
            </article>
          );
        }),
      )}
    </div>
  );
}

type RuleAndScheduleProps = {
  detail: MonitorDetail;
  setEditOpen: Dispatch<SetStateAction<boolean>>;
  ruleMetadata: [string, string][];
};

function RuleAndSchedule({ detail, setEditOpen, ruleMetadata }: RuleAndScheduleProps) {
  return (
    <SectionCard
      title="Rule and schedule"
      right={
        detail.can_edit && (
          <Button size="sm" variant="ghost" onClick={() => setEditOpen(true)}>
            Change
          </Button>
        )
      }
    >
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {detail.conditions.map((c) => (
          <li key={c.id} className="text-[13px] text-[var(--text)]">
            {c.text}
          </li>
        ))}
      </ul>
      <div className="mt-3.5 grid grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))] gap-x-6 gap-y-3.5">
        {ruleMetadata.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <div className="text-xs text-[var(--muted-text)]">{k}</div>
            <div className="mt-px text-[13px] text-[var(--text)] break-words">{v}</div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

type AlertsAndActivityProps = { detail: MonitorDetail };

function AlertsAndActivity({ detail }: AlertsAndActivityProps) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] max-sm:grid-cols-1 gap-3.5">
      <SectionCard title="Past alerts" right={<span className="lbl">{detail.alerts.length}</span>}>
        {detail.alerts.length === 0 ? (
          <p className="lbl m-0">
            No alerts have fired yet. Alerts are recorded once when a condition becomes true.
          </p>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">
            {detail.alerts.map((a) => (
              <li key={a.alert_id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <span className="text-[13.5px] font-[550] text-[var(--text)] break-words">{a.summary}</span>
                  <span className="lbl shrink-0">{formatDateTime(a.created_at)}</span>
                </div>
                {a.evidence && (
                  <div className="mt-1.5">
                    <EvidenceLink evidence={a.evidence} context={{ spaceId: detail.space_id }} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard title="Recent checks" right={<span className="lbl">Limit {detail.daily_limit}/day</span>}>
        {detail.checks.length === 0 ? (
          <p className="lbl m-0">No checks have run yet.</p>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">
            {detail.checks.map((c) => {
              const st = CHECK_STATUS[c.status] ?? { variant: "secondary" as const, label: c.status };
              return (
                <li key={c.check_id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant={st.variant}>{st.label}</Badge>
                      <span className="text-[12.5px] text-[var(--muted-text)]">
                        {triggerLabel(c.trigger)}
                      </span>
                    </div>
                    <span className="lbl">{formatDateTime(c.created_at)}</span>
                  </div>
                  {c.problem && (
                    <div className="mt-[5px] text-[12.5px] text-[var(--warn-ink)] break-words">
                      {c.problem}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

type EditMonitorModalProps = {
  me: Person;
  spaces: Space[];
  onNotificationsChanged: (() => void) | undefined;
  detail: MonitorDetail;
  load: (silent?: boolean) => Promise<void>;
  editOpen: boolean;
  setEditOpen: Dispatch<SetStateAction<boolean>>;
};

function EditMonitorModal({
  me,
  spaces,
  onNotificationsChanged,
  detail,
  load,
  editOpen,
  setEditOpen,
}: EditMonitorModalProps) {
  return (
    <MonitorFormModal
      open={editOpen}
      mode="edit"
      me={me.principal_id}
      spaces={spaces}
      fixedSpaceId={detail.space_id}
      existing={detail}
      onClose={() => setEditOpen(false)}
      onSaved={() => {
        setEditOpen(false);
        toast.success("Monitor updated");
        void load(true);
        onNotificationsChanged?.();
      }}
    />
  );
}

type DeleteMonitorDialogProps = {
  detail: MonitorDetail;
  confirmDelete: boolean;
  setConfirmDelete: Dispatch<SetStateAction<boolean>>;
  busyAction: string | null;
  handleDelete: () => Promise<void>;
};

function DeleteMonitorDialog({
  detail,
  confirmDelete,
  setConfirmDelete,
  busyAction,
  handleDelete,
}: DeleteMonitorDialogProps) {
  return (
    <MonitorDialog
      open={confirmDelete}
      onClose={() => setConfirmDelete(false)}
      title="Delete monitor?"
      ariaLabel="Delete monitor"
      zIndexClass="z-[100]"
      maxWidthClass="max-w-[440px]"
      showClose={false}
    >
      <div className="px-[18px] py-4">
        <p className="m-0 text-[13.5px] text-[var(--text)]">
          Delete <strong>{detail.name}</strong>? Its check schedule, readings, and alert history will be
          permanently removed.
        </p>
      </div>
      <div className="flex items-center justify-end gap-2.5 px-[18px] py-3 border-t border-[var(--line)] bg-[var(--panel)]">
        <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busyAction === "delete"}>
          Cancel
        </Button>
        <Button variant="destructive" disabled={busyAction === "delete"} onClick={() => void handleDelete()}>
          {busyAction === "delete" && <Loader2 size={13} className="animate-spin" />}
          Delete monitor
        </Button>
      </div>
    </MonitorDialog>
  );
}

function MonitorDetailPage({
  monitorId,
  me,
  spaces,
  navigate,
  onNotificationsChanged,
}: FeatureViewProps & { monitorId: string; onNotificationsChanged?: () => void }) {
  const [detail, setDetail] = useState<MonitorDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const {
    load,
    editOpen,
    setEditOpen,
    confirmDelete,
    setConfirmDelete,
    busyAction,
    runAction,
    handleDelete,
    latestByCell,
    historyByCell,
  } = useMonitorDetail({
    monitorId,
    navigate,
    onNotificationsChanged,
    detail,
    setDetail,
    setLoading,
    setMissing,
    setError,
  });
  const conditionTextById = useMemo(
    () => new Map((detail?.conditions ?? []).map((c) => [c.id, c.text])),
    [detail?.conditions],
  );
  const [focusedCell, setFocusedCell] = useState<string | null>(null);
  if (loading) {
    return (
      <div className="page-view">
        <div className="page-inner">
          <div className="lbl flex items-center gap-2 py-6">
            <Loader2 size={15} className="animate-spin" /> Loading monitor…
          </div>
        </div>
      </div>
    );
  }
  if (missing) {
    return <MonitorUnavailable navigate={navigate} />;
  }
  if (error || !detail) {
    return <MonitorNotFound navigate={navigate} error={error} load={load} />;
  }
  const isWatchlist = detail.subjects.length > 1;
  const isCreator = detail.created_by === me.principal_id;
  const isFollowing = detail.tell_people.some((p) => p.id === me.principal_id);
  const canTakeOver =
    detail.state === "paused" &&
    !detail.can_edit &&
    detail.state_reason.toLowerCase().includes("take it over");
  const canCheckNow =
    (detail.state === "watching" || detail.state === "attention") &&
    detail.figures.length > 0 &&
    !detail.checking &&
    !detail.at_daily_limit;
  const focusChart = (cellKey: string) => {
    setFocusedCell(cellKey);
    document.getElementById(`mon-cell-${cellKey}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  const ruleMetadata = buildRuleMetadata(detail);
  return (
    <Page
      title={detail.name}
      back={{ label: "Monitors", onClick: () => navigate({ view: "monitors" }) }}
      meta={<MonitorStateBadge navigate={navigate} detail={detail} />}
      actions={
        <MonitorOptionsMenu
          detail={detail}
          load={load}
          setEditOpen={setEditOpen}
          setConfirmDelete={setConfirmDelete}
          busyAction={busyAction}
          runAction={runAction}
          isCreator={isCreator}
          isFollowing={isFollowing}
          canTakeOver={canTakeOver}
          canCheckNow={canCheckNow}
        />
      }
    >
      {detail.state === "confirm" && (
        <StoppedMonitorBanner
          detail={detail}
          busyAction={busyAction}
          runAction={runAction}
          isCreator={isCreator}
        />
      )}

      {detail.state === "attention" && detail.state_reason && (
        <LastCheckFailedBanner detail={detail} setEditOpen={setEditOpen} />
      )}

      {detail.state === "paused" && detail.state_reason && (
        <MissingFiguresBanner
          detail={detail}
          busyAction={busyAction}
          runAction={runAction}
          canTakeOver={canTakeOver}
        />
      )}

      {!detail.seen_by_everyone && detail.space_kind === "private" && detail.can_edit && (
        <NewMonitorBanner busyAction={busyAction} runAction={runAction} />
      )}

      {detail.at_daily_limit && detail.state !== "paused" && (
        <Banner tone="warn">
          This monitor reached its daily limit of {detail.daily_limit} checks. Raise the limit in Edit if you
          need another check today.
        </Banner>
      )}

      {isWatchlist && detail.figures.length > 0 && (
        <WatchlistOverview detail={detail} latestByCell={latestByCell} focusChart={focusChart} />
      )}

      {detail.figures.length > 0 && (
        <FigureCards
          detail={detail}
          latestByCell={latestByCell}
          historyByCell={historyByCell}
          conditionTextById={conditionTextById}
          focusedCell={focusedCell}
        />
      )}

      <RuleAndSchedule detail={detail} setEditOpen={setEditOpen} ruleMetadata={ruleMetadata} />

      <AlertsAndActivity detail={detail} />

      <EditMonitorModal
        me={me}
        spaces={spaces}
        onNotificationsChanged={onNotificationsChanged}
        detail={detail}
        load={load}
        editOpen={editOpen}
        setEditOpen={setEditOpen}
      />

      <DeleteMonitorDialog
        detail={detail}
        confirmDelete={confirmDelete}
        setConfirmDelete={setConfirmDelete}
        busyAction={busyAction}
        handleDelete={handleDelete}
      />
    </Page>
  );
}

type FilterTab = "all" | "attention" | "watching" | "paused";

export function MonitorsView(
  props: FeatureViewProps & { monitorId?: string; onNotificationsChanged?: () => void },
) {
  return props.monitorId ? (
    <MonitorDetailPage {...props} monitorId={props.monitorId} />
  ) : (
    <MonitorListPage {...props} />
  );
}

function useMonitorList(
  monitors: MonitorSummary[],
  setMonitors: Dispatch<SetStateAction<MonitorSummary[]>>,
  setLoading: Dispatch<SetStateAction<boolean>>,
): {
  error: string;
  load: (silent?: boolean) => Promise<void>;
  counts: { all: number; attention: number; watching: number; paused: number };
  tab: FilterTab;
  setTab: Dispatch<SetStateAction<FilterTab>>;
  spaceFilter: string;
  setSpaceFilter: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  filtered: MonitorSummary[];
} {
  const [error, setError] = useState("");
  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      setMonitors((await monitorsApi.list(undefined, 200)).monitors);
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load monitors.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load(false);
  }, [load]);
  const counts = useMemo(() => {
    let attention = 0,
      watching = 0,
      paused = 0;
    for (const m of monitors) {
      if (m.state === "attention" || m.state === "confirm") attention += 1;
      else if (m.state === "watching") watching += 1;
      else if (m.state === "paused") paused += 1;
    }
    return { all: monitors.length, attention, watching, paused };
  }, [monitors]);
  const [tab, setTab] = useState<FilterTab>("all");
  const [spaceFilter, setSpaceFilter] = useState("");
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monitors.filter((m) => {
      if (tab === "attention" && m.state !== "attention" && m.state !== "confirm") return false;
      if (tab === "watching" && m.state !== "watching") return false;
      if (tab === "paused" && m.state !== "paused") return false;
      if (spaceFilter && m.space_id !== spaceFilter) return false;
      if (q) {
        const hay = [m.name, m.space_name, ...m.subjects.map((s) => s.name), ...m.figures.map((f) => f.name)]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [monitors, tab, spaceFilter, search]);
  return { error, load, counts, tab, setTab, spaceFilter, setSpaceFilter, search, setSearch, filtered };
}

type QuickMonitorFormProps = {
  memberSpaces: Space[];
  quickSpace: string;
  setQuickSpace: Dispatch<SetStateAction<string>>;
  openModal: (reqText?: string) => void;
  quickText: string;
  setQuickText: Dispatch<SetStateAction<string>>;
};

function QuickMonitorForm({
  memberSpaces,
  quickSpace,
  setQuickSpace,
  openModal,
  quickText,
  setQuickText,
}: QuickMonitorFormProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        openModal(quickText.trim());
      }}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <Input
          id="mon-quick-prompt"
          aria-label="What to watch, in your own words"
          className="flex-[1_1_220px] min-w-0 max-w-full"
          value={quickText}
          onChange={(e) => setQuickText(e.target.value)}
          placeholder="Say what to watch, like “tell me if Northwind's headroom drops below 10%”"
        />
        <select
          aria-label="Space for new monitor"
          value={quickSpace}
          onChange={(e) => setQuickSpace(e.target.value)}
        >
          {memberSpaces.map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
        <Button type="submit" variant="secondary" disabled={!quickText.trim()}>
          Draft it
        </Button>
      </div>
    </form>
  );
}

type MonitorFiltersProps = {
  memberSpaces: Space[];
  counts: { all: number; attention: number; watching: number; paused: number };
  tab: FilterTab;
  setTab: Dispatch<SetStateAction<FilterTab>>;
  spaceFilter: string;
  setSpaceFilter: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
};

function MonitorFilters({
  memberSpaces,
  counts,
  tab,
  setTab,
  spaceFilter,
  setSpaceFilter,
  search,
  setSearch,
}: MonitorFiltersProps) {
  return (
    <div className="page-filters">
      <div className="mon-tabs" role="tablist" aria-label="Filter monitors by state">
        {(
          [
            ["all", "All", counts.all],
            ["attention", "Needs action", counts.attention],
            ["watching", "Watching", counts.watching],
            ["paused", "Paused", counts.paused],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={cn("mon-tab", tab === key && "is-active")}
            onClick={() => setTab(key)}
          >
            <span>{label}</span>
            {count > 0 && <span className="mon-tab-count">{count}</span>}
          </button>
        ))}
      </div>

      <div className="at-end">
        <div className="page-search">
          <Search size={14} />
          <input
            aria-label="Search monitors"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search monitors"
          />
        </div>
        <select
          aria-label="Filter by space"
          className="version-select"
          value={spaceFilter}
          onChange={(e) => setSpaceFilter(e.target.value)}
        >
          <option value="">All spaces</option>
          {memberSpaces.map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

type MonitorRowsProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  filtered: MonitorSummary[];
  busyId: string | null;
  quickConfirm: (m: MonitorSummary) => Promise<void>;
};

function MonitorRows({ me, navigate, filtered, busyId, quickConfirm }: MonitorRowsProps) {
  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--card)] divide-y divide-[var(--line)]">
      {filtered.map((m) => {
        const subjectNames = new Map(m.subjects.map((s) => [s.id, s.name]));
        const figureNames = new Map(m.figures.map((f) => [f.id, f.name]));
        const isWatchlist = m.subjects.length > 1;
        const valueCells = m.latest.filter((r) => r.status === "value");
        return (
          <article
            key={m.monitor_id}
            className="is-link flex items-center gap-x-6 gap-y-3 flex-wrap px-4 py-3.5 hover:bg-[var(--hover)] first:rounded-t-[11px] last:rounded-b-[11px]"
          >
            <div className="flex-[1_1_320px] min-w-0">
              <button
                type="button"
                className="link-cover text-sm font-semibold [overflow-wrap:anywhere]"
                onClick={() => navigate({ view: "monitors", monitorId: m.monitor_id })}
              >
                {m.name}
              </button>
              <div className="mt-[3px] flex flex-wrap gap-x-3.5 gap-y-0.5 text-[12.5px] text-[var(--muted-text)]">
                <span
                  className={cn(
                    "state",
                    m.breaches > 0
                      ? "is-bad"
                      : m.state === "attention"
                        ? "is-warn"
                        : m.state === "confirm"
                          ? "is-new"
                          : m.state === "watching" && "is-ok",
                  )}
                >
                  {m.breaches > 0
                    ? `${m.breaches} ${m.breaches === 1 ? "breach" : "breaches"}`
                    : m.checking
                      ? "Checking"
                      : stateLabel(m.state)}
                </span>
                <span className="truncate max-w-[min(260px,60vw)]" title={m.space_name}>
                  {m.space_name}
                </span>
                <span title={formatChecksEstimate(m.checks_per_month, m.on_changes)}>
                  {m.last_check ? `Checked ${formatShortTime(m.last_check.created_at)}` : "Not checked yet"}
                </span>
                {m.next_check_at && <span>Next {formatShortTime(m.next_check_at)}</span>}
              </div>
              {m.state_reason && (
                <p className="mt-1 mb-0 text-[12.5px] text-[var(--soft)] line-clamp-1">{m.state_reason}</p>
              )}
              {!m.state_reason && m.last_alert && (
                <p
                  className="mt-1 mb-0 text-[12.5px] text-[var(--soft)] line-clamp-1"
                  title={m.last_alert.summary}
                >
                  {formatShortTime(m.last_alert.created_at)}: {m.last_alert.summary}
                </p>
              )}
            </div>

            {valueCells.length > 0 && (
              <dl className="m-0 flex items-center flex-wrap gap-x-6 gap-y-2 max-w-full">
                {valueCells.slice(0, 3).map((c) => {
                  const sub = subjectNames.get(c.subject) ?? "";
                  const fig = figureNames.get(c.figure) ?? "";
                  const label = isWatchlist ? `${sub} · ${fig}` : fig || sub;
                  return (
                    <div key={`${c.subject}-${c.figure}`}>
                      <dt
                        className="max-w-[190px] [overflow-wrap:anywhere] text-balance leading-[1.35] text-xs text-[var(--muted-text)]"
                        title={label}
                      >
                        {label}
                      </dt>
                      <dd
                        className={cn(
                          "m-0 text-[15px] font-semibold tabular-nums",
                          c.breached.length > 0 && "text-[var(--alert-ink)]",
                        )}
                      >
                        {c.shown}
                      </dd>
                    </div>
                  );
                })}
                {valueCells.length > 3 && <span className="lbl">+{valueCells.length - 3}</span>}
              </dl>
            )}

            {m.state === "confirm" && m.created_by === me.principal_id && (
              <Button
                size="sm"
                variant="accent"
                className="above"
                disabled={busyId === m.monitor_id}
                onClick={() => void quickConfirm(m)}
              >
                {busyId === m.monitor_id && <Loader2 size={12} className="animate-spin" />}
                Start
              </Button>
            )}
          </article>
        );
      })}
    </div>
  );
}

function MonitorListPage({
  me,
  spaces,
  navigate,
  onNotificationsChanged,
}: FeatureViewProps & { onNotificationsChanged?: () => void }) {
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [quickSpace, setQuickSpace] = useState(() => pickDefaultSpace(memberSpaces));
  useEffect(() => {
    if (!quickSpace && memberSpaces[0]) setQuickSpace(pickDefaultSpace(memberSpaces));
  }, [memberSpaces, quickSpace]);
  const [monitors, setMonitors] = useState<MonitorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const { error, load, counts, tab, setTab, spaceFilter, setSpaceFilter, search, setSearch, filtered } =
    useMonitorList(monitors, setMonitors, setLoading);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalAutoDraft, setModalAutoDraft] = useState(false);
  const [modalRequest, setModalRequest] = useState("");
  const openModal = (reqText = "") => {
    setModalRequest(reqText);
    setModalAutoDraft(Boolean(reqText));
    setModalOpen(true);
  };
  const [busyId, setBusyId] = useState<string | null>(null);
  const quickConfirm = async (m: MonitorSummary) => {
    setBusyId(m.monitor_id);
    try {
      await monitorsApi.act(m.monitor_id, "confirm");
      invalidateSpaceMonitors(m.space_id);
      toast.success(`Started "${m.name}"`);
      onNotificationsChanged?.();
      await load(true);
    } catch (err) {
      toast.error((err as Error).message || "Could not start monitor.");
    } finally {
      setBusyId(null);
    }
  };
  const [quickText, setQuickText] = useState("");
  return (
    <Page
      hub="monitors"
      actions={
        <Button variant="accent" onClick={() => openModal()} disabled={memberSpaces.length === 0}>
          <Plus size={14} /> New monitor
        </Button>
      }
    >
      {memberSpaces.length > 0 && (
        <QuickMonitorForm
          memberSpaces={memberSpaces}
          quickSpace={quickSpace}
          setQuickSpace={setQuickSpace}
          openModal={openModal}
          quickText={quickText}
          setQuickText={setQuickText}
        />
      )}

      <MonitorFilters
        memberSpaces={memberSpaces}
        counts={counts}
        tab={tab}
        setTab={setTab}
        spaceFilter={spaceFilter}
        setSpaceFilter={setSpaceFilter}
        search={search}
        setSearch={setSearch}
      />

      {loading ? (
        <div className="lbl flex items-center gap-2 py-6">
          <Loader2 size={15} className="animate-spin" /> Loading monitors…
        </div>
      ) : error ? (
        <div className="alert-box flex items-center justify-between gap-2.5" role="alert">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load(false)}>
            Retry
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="page-empty">
          <Radar size={22} />
          <h2>{monitors.length === 0 ? "No monitors yet" : "No monitors match these filters"}</h2>
          <p>
            {monitors.length === 0
              ? "Watch a covenant, leverage ratio, credit rating, or issuer watchlist across any of your spaces. You can also ask in a chat or click Monitor this on any answer."
              : "Try clearing the search or switching tabs."}
          </p>
          {monitors.length === 0 && memberSpaces.length > 0 && (
            <Button variant="accent" onClick={() => openModal()}>
              <Plus size={14} /> Set up your first monitor
            </Button>
          )}
        </div>
      ) : (
        <MonitorRows
          me={me}
          navigate={navigate}
          filtered={filtered}
          busyId={busyId}
          quickConfirm={quickConfirm}
        />
      )}

      <MonitorFormModal
        open={modalOpen}
        mode="create"
        me={me.principal_id}
        spaces={spaces}
        initialSpaceId={quickSpace}
        initialRequest={modalRequest}
        autoDraft={modalAutoDraft}
        onClose={() => setModalOpen(false)}
        onSaved={(created) => {
          setModalOpen(false);
          setQuickText("");
          toast.success(`Monitor "${created.name}" created`);
          navigate({ view: "monitors", monitorId: created.monitor_id });
        }}
      />
    </Page>
  );
}
