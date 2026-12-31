import { SWIMLANE_CHROME_WIDTH, SWIMLANE_FIT_INSET } from "@/components/affectui/swimlane/swimlane-constants";
import { type SwimlaneMenuItem } from "@/components/affectui/swimlane/swimlane-types";
import type { RunState, StreamDraft, Approval, Artifact } from "@/lib/api";
import { getServerClockOffsetMs } from "@/lib/http/server-clock";
import { mergeSteps, fromTaskStep, fromActivity } from "@/lib/runs/steps/run-step";
import { isRunOver as isOver } from "@/lib/runs/run-store";
import { buildRunSwimlane } from "@/lib/runs/swimlane/build-run-swimlane";
import { type RunSwimlane } from "@/lib/runs/swimlane/swimlane-input";
import { GitBranch, ScrollText, Square } from "lucide-react";
import { useRef, useState, useEffect, useMemo, useCallback } from "react";
import type { ChatRun } from "./chat-run-swimlane-types";

const STATUS_WORDS: Record<RunSwimlane["statusLabel"], string> = {
  running: "Running",
  waiting: "Needs approval",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};
type UseRunCardOptions = {
  run: ChatRun;
  state: RunState | undefined;
  draft: StreamDraft | undefined;
  approvals: Approval[] | undefined;
  files: Artifact[] | undefined;
  width: number;
  onOpen: (() => void) | undefined;
  onLineage: (() => void) | undefined;
  onStop: (() => void) | undefined;
};

type UseRunCardModelOptions = {
  run: ChatRun;
  state: RunState | undefined;
  draft: StreamDraft | undefined;
  approvals: Approval[] | undefined;
  files: Artifact[] | undefined;
  width: number;
  id: string;
  prompt: string | null | undefined;
  status: string | undefined;
  now: number;
};

function useRunCardModel({
  run,
  state,
  draft,
  approvals,
  files,
  width,
  id,
  prompt,
  status,
  now,
}: UseRunCardModelOptions) {
  const savedSteps = state?.workflow?.steps;
  const activities = draft?.activities;
  const subagents = draft?.subagents;
  const steps = useMemo(
    () => mergeSteps((savedSteps ?? []).map(fromTaskStep), (activities ?? []).map(fromActivity), id),
    [savedSteps, activities, id],
  );
  const pendingApprovalTaskIds = useMemo(() => {
    const agents = new Set([
      id,
      ...(subagents ?? []).map((s) => s.task_id),
      ...steps.map((s) => s.childTaskId ?? s.taskId),
    ]);
    const asking = (approvals ?? []).filter((a) => a.status === "pending" && agents.has(a.task_id));
    return [...new Set(asking.map((a) => a.task_id))];
  }, [approvals, id, subagents, steps]);
  const phase = draft?.phase;
  const hasWriting = Boolean(draft?.writing);
  const { tool: writingTool = "", lines: writingLines = 0, chars: writingChars } = draft?.writing ?? {};
  const hasText = Boolean(draft?.text);
  const draftStartedAt = draft?.started_at;
  const updatedSec = Math.floor((draft?.updatedAt ?? 0) / 1000);
  const clockOffsetMs = draft?.serverClockOffsetMs ?? getServerClockOffsetMs();
  const createdAt = state?.created_at ?? run.createdAt;
  const endedAt = run.endedAt ?? state?.ended_at;
  const durationMs = state?.usage?.latency_ms;
  const fittedWidth = width - SWIMLANE_CHROME_WIDTH - SWIMLANE_FIT_INSET;
  const card = useMemo(() => {
    if (!status) return null;
    return buildRunSwimlane({
      rootTaskId: id,
      prompt,
      steps,
      subagents,
      draft: {
        phase,
        writing: hasWriting ? { tool: writingTool, lines: writingLines, chars: writingChars } : null,
        text: hasText ? "…" : "",
        started_at: draftStartedAt,
        updatedAt: updatedSec * 1000,
      },
      startedAt: createdAt,
      endedAt,
      durationMs,
      runStatus: !isOver(status)
        ? "running"
        : status === "failed"
          ? "failed"
          : status.startsWith("cancel")
            ? "cancelled"
            : "done",
      hasPendingApproval: pendingApprovalTaskIds.length > 0,
      pendingApprovalTaskIds,
      files,
      nowMs: Math.max(now, Date.now()),
      clockOffsetMs,
      fittedWidth,
    });
  }, [
    id,
    prompt,
    status,
    steps,
    subagents,
    phase,
    hasWriting,
    writingTool,
    writingLines,
    writingChars,
    hasText,
    draftStartedAt,
    updatedSec,
    createdAt,
    endedAt,
    durationMs,
    pendingApprovalTaskIds,
    files,
    now,
    clockOffsetMs,
    fittedWidth,
  ]);
  return card;
}

export function useRunCard({
  run,
  state,
  draft,
  approvals,
  files,
  width,
  onOpen,
  onLineage,
  onStop,
}: UseRunCardOptions) {
  const { id, prompt, status } = run;

  const isActive = Boolean(status && !isOver(status));
  const handlers = useRef({ onOpen, onLineage, onStop });
  handlers.current = { onOpen, onLineage, onStop };
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!isActive) return;
    let timer: number | undefined;
    const go = () => {
      window.clearInterval(timer);
      if (document.visibilityState === "hidden") return;
      setNow(Date.now());
      timer = window.setInterval(() => setNow(Date.now()), 1000);
    };
    go();
    document.addEventListener("visibilitychange", go);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", go);
    };
  }, [isActive, id]);
  const card = useRunCardModel({ run, state, draft, approvals, files, width, id, prompt, status, now });
  const canOpen = Boolean(onOpen);
  const canTrace = Boolean(onLineage);
  const canStop = isActive && Boolean(onStop);
  const menuItems = useMemo<SwimlaneMenuItem[]>(() => {
    const items: (SwimlaneMenuItem | false)[] = [
      canOpen && {
        id: "details",
        label: "View run details",
        icon: <ScrollText size={14} />,
        onSelect: () => handlers.current.onOpen?.(),
      },
      canTrace && {
        id: "lineage",
        label: "How it was made",
        icon: <GitBranch size={14} />,
        onSelect: () => handlers.current.onLineage?.(),
      },
      canStop && {
        id: "stop",
        label: "Stop run",
        icon: <Square size={13} />,
        danger: true,
        onSelect: () => handlers.current.onStop?.(),
      },
    ];
    return items.filter((i) => i !== false);
  }, [canOpen, canTrace, canStop]);
  const openRun = useCallback(() => handlers.current.onOpen?.(), []);
  const statusLabel = card?.statusLabel;
  const asks = card?.asks;
  const headerActions = useMemo(
    () =>
      statusLabel && (
        <span className="run-timeline-status" data-state={statusLabel} data-testid="conclave-swimlane-status">
          <i aria-hidden="true" />
          {statusLabel === "waiting" && asks ? "Needs an answer" : STATUS_WORDS[statusLabel]}
        </span>
      ),
    [statusLabel, asks],
  );
  return { isActive, card, canOpen, menuItems, openRun, headerActions };
}
