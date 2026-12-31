import * as Popover from "@radix-ui/react-popover";
import { ChartNoAxesGantt } from "lucide-react";
import { type Dispatch, type SetStateAction, useState, useSyncExternalStore } from "react";

import { isRunOver as isOver, useRunState } from "@/lib/runs/run-store";
import { cn } from "@/lib/utils";
import { RunTimelinePanel } from "./RunTimelinePanel";
import type { ChatRunSwimlaneProps, ChatRun } from "./chat-run-swimlane-types";
import { runsOf } from "./runs-of";
import type { Approval, Artifact, RunState, StreamDraft } from "@/lib/api";

const ROOM_WIDTH = 560;
const THREAD_WIDTH = 420;
const EDGE = 12;

const windowSize = () =>
  typeof window === "undefined" ? "1280x800" : `${window.innerWidth}x${window.innerHeight}`;
function onResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}
function useWindowSize(): { width: number; height: number } {
  const [width, height] = useSyncExternalStore(onResize, windowSize, () => "1280x800")
    .split("x")
    .map(Number);
  return { width: width!, height: height! };
}

type RunSwimlanePopoverProps = {
  approvals: Approval[] | undefined;
  files: Artifact[] | undefined;
  inThread: boolean;
  onOpenTask: ((taskId: string) => void) | undefined;
  onCancelTask: ((taskId: string) => void) | undefined;
  onLineage: ((taskId: string) => void) | undefined;
  active: ChatRun[];
  setChosen: Dispatch<SetStateAction<string | undefined>>;
  run: ChatRun;
  id: string;
  draft: StreamDraft | undefined;
  state: RunState | undefined;
  width: number;
  maxVisibleLanes: number;
  close: () => void;
};

function RunSwimlanePopover({
  approvals,
  files,
  inThread,
  onOpenTask,
  onCancelTask,
  onLineage,
  active,
  setChosen,
  run,
  id,
  draft,
  state,
  width,
  maxVisibleLanes,
  close,
}: RunSwimlanePopoverProps) {
  return (
    <Popover.Portal>
      <Popover.Content
        align="end"
        sideOffset={8}
        collisionPadding={EDGE}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
        aria-label={inThread ? "Thread run activity" : "Run activity"}
        data-testid="conclave-swimlane-popover"
        className={cn("run-timeline-pop", inThread && "is-thread")}
        style={{ width }}
      >
        <RunTimelinePanel
          run={run}
          state={state}
          draft={draft}
          active={active}
          onChoose={setChosen}
          approvals={approvals}
          files={files}
          inThread={inThread}
          width={width}
          maxVisibleLanes={maxVisibleLanes}
          onOpen={
            onOpenTask &&
            (() => {
              close();
              onOpenTask(id);
            })
          }
          onLineage={
            onLineage &&
            (() => {
              close();
              onLineage(id);
            })
          }
          onStop={
            onCancelTask &&
            (() => {
              close();
              onCancelTask(id);
            })
          }
        />
      </Popover.Content>
    </Popover.Portal>
  );
}

export function ChatRunSwimlane(props: ChatRunSwimlaneProps) {
  const {
    approvals,
    files,
    inThread = false,
    tasksFresh = true,
    onOpenTask,
    onCancelTask,
    onLineage,
  } = props;
  const size = useWindowSize();
  const runs = runsOf(props);
  const going = runs.filter((r) => r.status && !isOver(r.status));
  const mine = going.filter((r) => r.requestedBy === props.me);
  const active = [...mine, ...going.filter((r) => !mine.includes(r))];
  const [chosen, setChosen] = useState<string>();
  const run: ChatRun | undefined = active.find((r) => r.id === chosen) ?? active[0] ?? runs[0];
  const id = run?.id;
  const over = isOver(run?.status);
  const streaming = Boolean(run?.draft);
  const [lastDraft, setLastDraft] = useState(run?.draft);
  if (run?.draft && run.draft !== lastDraft) setLastDraft(run.draft);
  else if (lastDraft && lastDraft.task_id !== id) setLastDraft(undefined);
  const draft = run?.draft ?? (lastDraft?.task_id === id ? lastDraft : undefined);
  const state = useRunState(id, { active: !over, streaming, settle: over });
  const live = active.filter((r) => tasksFresh || r.draft);
  const agents = new Set<string | null | undefined>([
    ...live.map((r) => r.id),
    ...live.flatMap((r) => (r.draft?.subagents ?? []).map((s) => s.task_id)),
    ...live.flatMap((r) => (r.draft?.activities ?? []).map((a) => a.child_task_id ?? a.agent_task_id)),
    ...(run && live.includes(run)
      ? (state?.workflow?.steps ?? []).map((s) => s.childTaskId ?? s.taskId)
      : []),
  ]);
  const asks = (approvals ?? []).some((a) => a.status === "pending" && agents.has(a.task_id));
  const asksPerson = props.messages.some(
    (m) => m.kind === "question" && m.body.status === "pending" && agents.has(m.task_id),
  );
  const cue = live.length === 0 ? "idle" : asks || asksPerson ? "waiting" : "running";
  const [open, setOpen] = useState(false);
  if (!run && open) setOpen(false);
  if (!run || !id) return null;
  const width = Math.min(inThread ? THREAD_WIDTH : ROOM_WIDTH, size.width - 2 * EDGE);
  const maxVisibleLanes = Math.max(2, Math.min(6, Math.floor((size.height - 300) / 44)));
  const name = inThread ? "Thread run timeline" : "Agent activity timeline";
  const told =
    cue === "waiting"
      ? asks
        ? "waiting for approval"
        : "waiting for an answer"
      : cue === "running"
        ? "run in progress"
        : "";
  const close = () => setOpen(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="head-icon-btn run-timeline-btn"
          data-testid="conclave-swimlane-trigger"
          data-run-state={cue}
          aria-label={told ? `${name}, ${told}` : name}
          title={name}
        >
          <ChartNoAxesGantt size={inThread ? 15 : 16} aria-hidden="true" />
          {cue !== "idle" && <span className="run-timeline-dot" data-state={cue} aria-hidden="true" />}
        </button>
      </Popover.Trigger>
      <RunSwimlanePopover
        approvals={approvals}
        files={files}
        inThread={inThread}
        onOpenTask={onOpenTask}
        onCancelTask={onCancelTask}
        onLineage={onLineage}
        active={active}
        setChosen={setChosen}
        run={run}
        id={id}
        draft={draft}
        state={state}
        width={width}
        maxVisibleLanes={maxVisibleLanes}
        close={close}
      />
    </Popover.Root>
  );
}
