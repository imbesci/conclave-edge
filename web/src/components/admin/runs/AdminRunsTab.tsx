import { Square } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { runsApi, type RunningAgent, type RunningAgents, type RunningState } from "@/lib/account/access";
import { ApiError, formatModelShortName } from "@/lib/api";
import { humanToolName } from "@/lib/format/tools";
import { Input } from "../../ui/Input";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { AdminFilterBar } from "../shared/AdminPrimitives";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";

const POLL_MS = 5000;

const STATES: Record<
  RunningState,
  { label: string; variant: "secondary" | "warning" | "destructive" | "outline" }
> = {
  working: { label: "Working", variant: "secondary" },
  waiting_approval: { label: "Waiting for approval", variant: "outline" },
  waiting_answer: { label: "Waiting for an answer", variant: "outline" },
  quiet: { label: "No news", variant: "warning" },
  lost: { label: "Not responding", variant: "destructive" },
  not_started: { label: "Not started yet", variant: "warning" },
  unknown: { label: "Running", variant: "outline" },
};
const isTrouble = (r: RunningAgent) => r.state === "lost" || r.state === "quiet" || r.state === "not_started";

const PURPOSES: Record<string, string> = {
  workflow: "Workflow",
  "grid.row": "Review grid",
  "monitor.check": "Monitor check",
  "monitor.draft": "Monitor setup",
  "review.apply": "Applying review comments",
  "verify.message": "Checking an answer",
};
const ROOMS: Record<string, string> = {
  private: "Private room",
  personal: "Personal chat",
  division: "Division room",
};

function span(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

function titleOf(r: RunningAgent): string {
  if (r.prompt) return r.prompt;
  if (r.unattended) return "Scheduled playbook";
  if (r.purpose !== "chat") return PURPOSES[r.purpose] ?? "Background run";
  return "Prompt hidden: you can't read this chat";
}

const matches = (r: RunningAgent, words: string) =>
  [r.task_id, r.requested_by_name, r.requested_by, r.space_name, r.division_name, titleOf(r)].some((s) =>
    s?.toLowerCase().includes(words),
  );

export function AdminRunsTab({ onOpenTask }: { onOpenTask?: (taskId: string) => void }) {
  const [data, setData] = useState<RunningAgents | null>(null);
  const [problem, setProblem] = useState("");
  const [search, setSearch] = useState("");
  const stopped = useRef(new Set<string>());

  const load = useCallback(async () => {
    try {
      const got = await runsApi.running();
      setData({ ...got, runs: got.runs.filter((r) => !stopped.current.has(r.task_id)) });
      setProblem("");
    } catch (err) {
      setProblem((err as Error).message);
    }
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    let gone = false;
    const next = async () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "hidden") await load();
      window.clearTimeout(timer);
      if (!gone) timer = window.setTimeout(next, POLL_MS);
    };
    const onShow = () => document.visibilityState !== "hidden" && void next();
    void next();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      gone = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [load]);

  const onStopped = (taskId: string) => {
    stopped.current.add(taskId);
    setData((d) => d && { ...d, runs: d.runs.filter((r) => r.task_id !== taskId) });
  };

  if (!data) {
    if (!problem) return <div className="lbl">Loading…</div>;
    return (
      <AdminEmptyState
        role="alert"
        title="Running agents didn’t load"
        description={problem}
        action={<Button onClick={() => void load()}>Try again</Button>}
      />
    );
  }
  const words = search.trim().toLowerCase();
  const shown = data.runs
    .filter((r) => !words || matches(r, words))
    .sort((a, b) => Number(isTrouble(b)) - Number(isTrouble(a)) || b.age_seconds - a.age_seconds);
  const trouble = data.runs.filter(isTrouble).length;

  return (
    <div className="flex flex-col gap-4" data-testid="conclave-admin-runs-tab">
      {problem && (
        <AdminAlertBanner tone="warn" role="alert">
          Can’t refresh: {problem} This list may be out of date.
        </AdminAlertBanner>
      )}
      {!data.agents_reachable && (
        <AdminAlertBanner tone="warn" role="status">
          The agents service isn’t answering, so it’s not known which runs are stuck. You can still stop them.
        </AdminAlertBanner>
      )}
      <AdminFilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Person, room, prompt or run ID"
        searchAriaLabel="Search running agents"
        actions={
          <span className="lbl" role="status">
            {data.runs.length}
            {data.more ? "+" : ""} running{trouble > 0 && ` · ${trouble} may need attention`}
          </span>
        }
      />
      {shown.length ? (
        <div className="row-list">
          {shown.map((r) => (
            <RunRow key={r.task_id} run={r} onOpenTask={onOpenTask} onStopped={onStopped} />
          ))}
        </div>
      ) : (
        <AdminEmptyState title={words ? "No running agent matches" : "No agents are running"} />
      )}
    </div>
  );
}

type RunListRowProps = {
  run: RunningAgent;
  onOpenTask: ((taskId: string) => void) | undefined;
  titleId: string;
  state: { label: string; variant: "secondary" | "warning" | "destructive" | "outline" };
  room: string;
  doing: string;
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  busy: boolean;
  stop: () => Promise<void>;
  asking: boolean;
  setAsking: Dispatch<SetStateAction<boolean>>;
};

function RunListRow({
  run,
  onOpenTask,
  titleId,
  state,
  room,
  doing,
  reason,
  setReason,
  busy,
  stop,
  asking,
  setAsking,
}: RunListRowProps) {
  return (
    <div
      className="list-row flex flex-col gap-2 text-[13px]"
      role="group"
      aria-labelledby={titleId}
      data-run-state={run.state}
    >
      <div className="flex items-start gap-3 max-[640px]:flex-wrap">
        <div className="flex min-w-0 flex-1 flex-col gap-1 max-[640px]:basis-full">
          <span id={titleId} className={run.prompt ? "line-clamp-2 break-words font-medium" : "lbl"}>
            {titleOf(run)}
          </span>
          <span className="lbl">
            {[
              run.unattended ? null : run.requested_by_name,
              room,
              run.division_name !== room ? run.division_name : null,
              run.model_id && formatModelShortName(run.model_id),
              run.subagents > 0 && `${run.subagents} subagent${run.subagents === 1 ? "" : "s"}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className="lbl">
            Started {span(run.age_seconds)} ago
            {run.quiet_seconds !== null &&
              (run.steps
                ? ` · ${doing ? `${doing}, ` : ""}last step ${span(run.quiet_seconds)} ago`
                : " · No steps yet")}
            {" · "}
            <code className="select-all break-all">{run.task_id}</code>
          </span>
        </div>
        <Badge variant={state.variant}>
          {state.label}
          {run.state === "quiet" && run.quiet_seconds !== null && ` for ${span(run.quiet_seconds)}`}
        </Badge>
        {run.can_open && onOpenTask && (
          <Button size="sm" variant="ghost" onClick={() => onOpenTask(run.task_id)}>
            Details
          </Button>
        )}
        {!asking && (
          <Button size="sm" variant="outline" aria-describedby={titleId} onClick={() => setAsking(true)}>
            <Square size={11} /> Stop
          </Button>
        )}
      </div>
      {asking && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void stop();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !busy) setAsking(false);
          }}
        >
          <Input
            autoFocus
            className="min-w-[180px] flex-1"
            aria-label="Reason for stopping"
            placeholder={
              run.unattended ? "Reason (optional)" : `Reason (optional), shown to ${run.requested_by_name}`
            }
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button type="submit" size="sm" variant="destructive" disabled={busy}>
            Stop run
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(false)}>
            Keep running
          </Button>
        </form>
      )}
    </div>
  );
}

function RunRow({
  run,
  onOpenTask,
  onStopped,
}: {
  run: RunningAgent;
  onOpenTask?: (taskId: string) => void;
  onStopped: (taskId: string) => void;
}) {
  const titleId = useId();
  const state = STATES[run.state];
  const room = run.space_name ?? ROOMS[run.space_kind] ?? "Room";
  const doing = run.tool_status === "running" && run.tool ? humanToolName(run.tool) : "";
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const stop = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { agent_told } = await runsApi.stop(run.task_id, reason.trim());
      if (agent_told) toast.success(`Stopped ${run.requested_by_name}’s run`);
      else
        toast.warning(
          "The run is stopped and can’t use tools any more, but its agent couldn’t be told yet. It may think on for a while.",
        );
      onStopped(run.task_id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast.info("This run had already ended.");
        onStopped(run.task_id);
        return;
      }
      toast.error((err as Error).message || "Could not stop the run");
      setBusy(false);
    }
  };
  const [asking, setAsking] = useState(false);
  return (
    <RunListRow
      run={run}
      onOpenTask={onOpenTask}
      titleId={titleId}
      state={state}
      room={room}
      doing={doing}
      reason={reason}
      setReason={setReason}
      busy={busy}
      stop={stop}
      asking={asking}
      setAsking={setAsking}
    />
  );
}
