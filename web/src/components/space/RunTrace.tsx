import {
  AlertCircle,
  Check,
  ChevronDown,
  Clock,
  Cpu,
  Database,
  FileCode2,
  FileSearch,
  GitBranch,
  Shapes,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Users,
} from "lucide-react";
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { resolveSourceProvider, SourceBadge } from "@/components/affectui/source-badge";
import { MatrixLoader, ThinkingState } from "@/components/affectui/thinking-state";
import { ToolCallCard, ToolCallGroup, type ToolCallStatus } from "@/components/affectui/tool-call-card";
import type { Artifact, StreamDraft } from "@/lib/api";
import {
  groupSteps,
  isStepRunning,
  nestSteps,
  type RunStep,
  type StepGroup,
  type SubagentInfo,
  type SubagentRun,
  type SubagentStatus,
} from "@/lib/run-steps";
import { buildRunThinkingSteps, type RunOutcome } from "@/lib/thinking-adapter";
import { cn, humanToolName } from "@/lib/utils";
import { Markdown } from "../viewers/Markdown";

export function toolIconFor(tool: string): ReactNode {
  const prefix = tool.split(".")[0] ?? "";
  if (tool === "sandbox.python" || tool === "sandbox.exec") {
    return <Terminal size={13} />;
  }
  if (
    tool.startsWith("sandbox.office") ||
    tool.startsWith("sandbox.render") ||
    tool.startsWith("sandbox.export") ||
    tool.startsWith("artifacts.")
  ) {
    return <FileCode2 size={13} />;
  }
  if (prefix === "diagrams") return <Shapes size={13} />;
  if (prefix === "store1") return <Database size={13} />;
  if (prefix === "crm") return <Users size={13} />;
  if (prefix === "docs" || prefix === "room_files") return <FileSearch size={13} />;
  if (prefix === "delegate") return <GitBranch size={13} />;
  if (prefix === "memory") return <Sparkles size={13} />;
  if (prefix === "actions") return <ShieldCheck size={13} />;
  if (prefix && prefix !== "sandbox" && prefix !== "skills") {
    const resolved = resolveSourceProvider({ provider: prefix });
    if (resolved !== "web") {
      return <SourceBadge provider={resolved} size="xs" className="h-[14px] w-[14px] p-[2px]" />;
    }
  }
  return <Cpu size={13} />;
}

export function toToolCallStatus(step: RunStep): ToolCallStatus {
  if (isStepRunning(step)) return "running";
  if (step.status === "failed" || step.error) return "error";
  return "success";
}

function StepCard({
  step,
  open,
  onOpenChange,
}: {
  step: RunStep;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const status = toToolCallStatus(step);
  return (
    <ToolCallCard
      name={step.label || humanToolName(step.tool)}
      icon={toolIconFor(step.tool)}
      status={status}
      args={step.args || undefined}
      result={step.detail || undefined}
      error={step.error || undefined}
      open={open}
      onOpenChange={onOpenChange}
      openOnError={false}
    />
  );
}

export function ThinkingLine({
  text,
  live = false,
  nested = false,
}: {
  text: string;
  live?: boolean;
  nested?: boolean;
}) {
  const isLiveHeader = live && !nested;
  return (
    <div className="reasoning-panel" data-testid="conclave-thinking-line">
      <ThinkingState
        status={isLiveHeader ? "thinking" : "done"}
        title="Thinking"
        doneLabel="Thought process"
        showTimer={false}
        announce={isLiveHeader}
        defaultOpen={false}
        steps={[]}
      >
        <div className="reasoning-body">
          <Markdown content={text} streaming={live} hideIds />
        </div>
      </ThinkingState>
    </div>
  );
}

type OpenSteps = {
  isOpen: (id: string) => boolean;
  setOpen: (id: string, open: boolean) => void;
};

function StepGroupView({ group: g, open }: { group: StepGroup; open: OpenSteps }) {
  if (g.steps.length === 1) {
    const step = g.steps[0]!;
    return (
      <StepCard
        step={step}
        open={open.isOpen(step.id)}
        onOpenChange={(next) => open.setOpen(step.id, next)}
      />
    );
  }
  return (
    <ToolCallGroup
      label={g.title}
      runningLabel={`${g.title}…`}
      failedCount={g.failed}
      defaultOpen={g.steps.some((s) => open.isOpen(s.id))}
    >
      {g.steps.map((s) => (
        <StepCard
          key={s.id}
          step={s}
          open={open.isOpen(s.id)}
          onOpenChange={(next) => open.setOpen(s.id, next)}
        />
      ))}
    </ToolCallGroup>
  );
}

const SUBAGENT_STATUS: Record<SubagentStatus, { words: string; icon: ReactNode }> = {
  running: { words: "Running", icon: <MatrixLoader size={12} active /> },
  waiting: {
    words: "Waiting for approval",
    icon: <ShieldCheck size={13} className="text-amber-600 dark:text-amber-400" />,
  },
  queued: { words: "Queued", icon: <Clock size={13} /> },
  done: { words: "Done", icon: <Check size={13} className="ui-tool__ok" /> },
  failed: { words: "Failed", icon: <AlertCircle size={13} className="text-destructive" /> },
};

const SUBAGENT_ABSORBED_STATUS = {
  words: "Finished",
  icon: <Check size={13} className="text-muted-foreground" />,
};

function SubagentCard({
  run,
  open,
  silent = false,
  showFailures = true,
}: {
  run: SubagentRun;
  open: OpenSteps;
  silent?: boolean;
  showFailures?: boolean;
}) {
  const panelId = useId();
  const groups = useMemo(() => groupSteps(run.steps), [run.steps]);
  const openIds = [run.delegate?.id, run.taskId]
    .filter((id) => id !== undefined)
    .map((id) => `subagent:${id}`);
  const isOpen = openIds.some(open.isOpen);
  const hideFailure = !showFailures && run.status === "failed";
  const status = hideFailure ? SUBAGENT_ABSORBED_STATUS : SUBAGENT_STATUS[run.status];
  const showFailedStyle = showFailures && run.status === "failed";
  const brief = run.brief?.trim() === run.title ? undefined : run.brief;
  return (
    <div
      className="ui-tool-group"
      data-testid="conclave-subagent"
      data-subagent-status={hideFailure ? "done" : run.status}
      data-open={isOpen || undefined}
    >
      {!silent && (
        <span className="sr-only" role="status" aria-live="polite">
          {`${run.title}: ${status.words}`}
        </span>
      )}
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => openIds.forEach((id) => open.setOpen(id, !isOpen))}
        className="ui-tool-group__head flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="inline-flex shrink-0">{status.icon}</span>
          <span className="ui-tool-group__label min-w-0 truncate">{run.title}</span>
          {brief && <span className="min-w-0 flex-1 basis-0 truncate font-normal opacity-75">{brief}</span>}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-normal tabular-nums">
          <span className={cn(showFailedStyle && "text-destructive")}>{status.words}</span>
          {run.stepCount > 0 && (
            <span className="opacity-75">{`· ${run.stepCount} step${run.stepCount === 1 ? "" : "s"}`}</span>
          )}
          <ChevronDown
            size={13}
            className={cn("ui-tool__chevron shrink-0 transition-transform", isOpen && "rotate-180")}
          />
        </span>
      </button>
      {isOpen && (
        <div id={panelId} className="ui-tool-group__list flex flex-col gap-1.5 border-t border-border/60 p-2">
          {brief && (
            <div className="px-2.5 py-1 text-[12.5px] text-muted-foreground whitespace-pre-wrap break-words">
              {brief}
            </div>
          )}
          {showFailures && run.error && (
            <div className="px-2.5 py-1 text-[12.5px] text-destructive whitespace-pre-wrap break-words">
              {run.error}
            </div>
          )}
          {groups.map((g) => (
            <StepGroupView key={g.id} group={g} open={open} />
          ))}
          {groups.length === 0 && (
            <div className="px-2.5 py-1 text-[12px] text-muted-foreground">No steps yet</div>
          )}
        </div>
      )}
    </div>
  );
}

export function RunTrace({
  steps,
  rootTaskId,
  subagents,
}: {
  steps: RunStep[];
  rootTaskId?: string;
  subagents?: SubagentInfo[];
}) {
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({});
  const items = useMemo(() => nestSteps(steps, rootTaskId, subagents), [steps, rootTaskId, subagents]);
  if (items.length === 0) return null;
  const open: OpenSteps = {
    isOpen: (id) => Boolean(openSteps[id]),
    setOpen: (id, next) =>
      setOpenSteps((prev) => (Boolean(prev[id]) === next ? prev : { ...prev, [id]: next })),
  };
  return (
    <div className="run-trace" data-testid="conclave-run-trace">
      {items.map((item) =>
        item.kind === "subagent" ? (
          <SubagentCard key={item.id} run={item.run} open={open} />
        ) : (
          <StepGroupView key={item.id} group={item.group} open={open} />
        ),
      )}
    </div>
  );
}

function useQuietFlag(isActive: boolean, updatedAt?: number): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (!isActive || !updatedAt) {
      setQuiet(false);
      return;
    }
    const remaining = 5000 - (Date.now() - updatedAt);
    if (remaining <= 0) {
      setQuiet(true);
      return;
    }
    setQuiet(false);
    const id = window.setTimeout(() => setQuiet(true), remaining);
    return () => window.clearTimeout(id);
  }, [isActive, updatedAt]);
  return quiet;
}

function runActions(onDetails?: () => void, onCancel?: () => void, extra?: ReactNode): ReactNode {
  if (!onDetails && !onCancel && !extra) return undefined;
  return (
    <div className="trace-foot flex flex-wrap items-center gap-2.5">
      {onDetails && (
        <button type="button" className="link-btn" onClick={onDetails}>
          Run details
        </button>
      )}
      {onCancel && (
        <button type="button" className="link-btn inline-flex items-center gap-1" onClick={onCancel}>
          <Square size={10} />
          Stop
        </button>
      )}
      {extra}
    </div>
  );
}

export function QuietRunLine({
  steps,
  startedAt,
  durationMs,
  stoppedLabel,
  onDetails,
  onCancel,
}: Pick<
  RunThinkingTraceProps,
  "steps" | "startedAt" | "durationMs" | "stoppedLabel" | "onDetails" | "onCancel"
>) {
  return (
    <div className="working-line-wrap" data-testid="conclave-quiet-run">
      <ThinkingState
        status={stoppedLabel ? "error" : "thinking"}
        title={steps.some((s) => s.status === "waiting") ? "Waiting" : "Working"}
        errorLabel={stoppedLabel ?? undefined}
        startedAt={startedAt}
        durationMs={durationMs}
        announce={!stoppedLabel}
        collapsible={false}
        steps={[]}
        actions={stoppedLabel ? runActions(onDetails) : runActions(undefined, onCancel)}
      />
    </div>
  );
}

export type RunThinkingTraceProps = {
  steps: RunStep[];
  rootTaskId?: string;
  subagents?: SubagentInfo[];
  draft?: StreamDraft;
  files?: Artifact[];
  startedAt?: string;
  durationMs?: number;
  isActive: boolean;
  runOutcome?: RunOutcome;
  stoppedLabel?: string | null;
  onDetails?: () => void;
  onCancel?: () => void;
  extraActions?: ReactNode;
  lazyExpandable?: boolean;
  loadingSteps?: boolean;
  stepsUnavailable?: boolean;
  onOpenChange?: (open: boolean) => void;
};

type UseTraceContentOptions = {
  steps: RunStep[];
  rootTaskId: string | undefined;
  subagents: SubagentInfo[] | undefined;
  draft: StreamDraft | undefined;
  files: Artifact[] | undefined;
  isActive: boolean;
  runOutcome: RunOutcome | undefined;
  stoppedLabel: string | null | undefined;
  draftPhase: string | undefined;
};

function useTraceContent({
  steps,
  rootTaskId,
  subagents,
  draft,
  files,
  isActive,
  runOutcome,
  stoppedLabel,
  draftPhase,
}: UseTraceContentOptions) {
  const writingTool = draft?.writing?.tool;
  const writingLines = draft?.writing?.lines;
  const writingChars = draft?.writing?.chars;
  const writingPreview = isActive && draftPhase === "writing" ? draft?.writing?.preview : undefined;
  const thinkingText = draft?.thinking ?? "";
  const quiet = useQuietFlag(isActive, draft?.updatedAt);
  const nestedItems = useMemo(() => nestSteps(steps, rootTaskId, subagents), [steps, rootTaskId, subagents]);
  const subagentRuns = useMemo(
    () =>
      nestedItems
        .filter((i): i is Extract<typeof i, { kind: "subagent" }> => i.kind === "subagent")
        .map((i) => i.run),
    [nestedItems],
  );
  const leadStepsOnly = useMemo(
    () =>
      nestedItems
        .filter((i): i is Extract<typeof i, { kind: "group" }> => i.kind === "group")
        .flatMap((i) => i.group.steps),
    [nestedItems],
  );
  const hasSubagents = subagentRuns.length > 0;
  const writingSummary = useMemo(
    () =>
      writingTool != null && writingLines != null
        ? { tool: writingTool, lines: writingLines, chars: writingChars }
        : null,
    [writingTool, writingLines, writingChars],
  );
  const effectiveOutcome: RunOutcome =
    runOutcome ??
    (isActive
      ? "running"
      : stoppedLabel
        ? /stop|cancel/i.test(stoppedLabel)
          ? "cancelled"
          : "failed"
        : "done");
  const isRunFailed = !isActive && effectiveOutcome === "failed";
  const thinkingSteps = useMemo(
    () =>
      buildRunThinkingSteps(steps, {
        rootTaskId,
        subagents,
        phase: draftPhase,
        writing: writingSummary,
        isActive,
        runOutcome: effectiveOutcome,
        quietSec: quiet ? 5 : 0,
        files,
        omitSubagents: hasSubagents,
      }),
    [
      steps,
      rootTaskId,
      subagents,
      draftPhase,
      writingSummary,
      isActive,
      effectiveOutcome,
      quiet,
      files,
      hasSubagents,
    ],
  );
  const failedStepCount = useMemo(
    () => steps.filter((s) => !isStepRunning(s) && (s.status === "failed" || Boolean(s.error))).length,
    [steps],
  );
  const hasThinkingText = Boolean(thinkingText.trim());
  const isStopped =
    Boolean(stoppedLabel) || effectiveOutcome === "failed" || effectiveOutcome === "cancelled";
  return {
    writingPreview,
    thinkingText,
    subagentRuns,
    leadStepsOnly,
    hasSubagents,
    isRunFailed,
    thinkingSteps,
    failedStepCount,
    hasThinkingText,
    isStopped,
  };
}

type ToolDetailsToggleProps = {
  rootTaskId: string | undefined;
  subagents: SubagentInfo[] | undefined;
  hasSubagents: boolean;
  showToolDetails: boolean;
  setShowToolDetails: Dispatch<SetStateAction<boolean>>;
  inspectableSteps: RunStep[];
};

function ToolDetailsToggle({
  rootTaskId,
  subagents,
  hasSubagents,
  showToolDetails,
  setShowToolDetails,
  inspectableSteps,
}: ToolDetailsToggleProps) {
  return (
    <div>
      <button
        type="button"
        className="link-btn text-[12px] text-muted-foreground"
        aria-expanded={showToolDetails}
        onClick={() => setShowToolDetails((v) => !v)}
      >
        {showToolDetails
          ? "Hide tool payloads"
          : `Inspect ${inspectableSteps.length} ${hasSubagents ? "lead " : ""}tool ${inspectableSteps.length === 1 ? "call" : "calls"}`}
      </button>
      {showToolDetails && (
        <div className="mt-1.5">
          <RunTrace
            steps={inspectableSteps}
            rootTaskId={rootTaskId}
            subagents={hasSubagents ? undefined : subagents}
          />
        </div>
      )}
    </div>
  );
}

export function RunThinkingTrace({
  steps,
  rootTaskId,
  subagents,
  draft,
  files,
  startedAt,
  durationMs,
  isActive,
  runOutcome,
  stoppedLabel,
  onDetails,
  onCancel,
  extraActions,
  lazyExpandable = false,
  loadingSteps = false,
  stepsUnavailable = false,
  onOpenChange,
}: RunThinkingTraceProps) {
  const draftPhase = draft?.phase;
  const {
    writingPreview,
    thinkingText,
    subagentRuns,
    leadStepsOnly,
    hasSubagents,
    isRunFailed,
    thinkingSteps,
    failedStepCount,
    hasThinkingText,
    isStopped,
  } = useTraceContent({
    steps,
    rootTaskId,
    subagents,
    draft,
    files,
    isActive,
    runOutcome,
    stoppedLabel,
    draftPhase,
  });
  const status = isActive ? "thinking" : isStopped ? "error" : "done";
  const [showToolDetails, setShowToolDetails] = useState(false);
  const [openSubagentSteps, setOpenSubagentSteps] = useState<Record<string, boolean>>({});
  if (
    !isActive &&
    !isStopped &&
    !lazyExpandable &&
    thinkingSteps.length === 0 &&
    !hasSubagents &&
    !hasThinkingText
  ) {
    return null;
  }
  const subagentOpen: OpenSteps = {
    isOpen: (id) => Boolean(openSubagentSteps[id]),
    setOpen: (id, next) =>
      setOpenSubagentSteps((prev) => (Boolean(prev[id]) === next ? prev : { ...prev, [id]: next })),
  };
  const headerMeta =
    isRunFailed && failedStepCount > 0 ? (
      <span className="shrink-0 text-[12px] font-medium tabular-nums text-destructive dark:text-red-400">
        · {failedStepCount} failed
      </span>
    ) : undefined;
  const inspectableSteps = hasSubagents ? leadStepsOnly : steps;
  const hasExtraBody = Boolean(
    hasSubagents || writingPreview || hasThinkingText || inspectableSteps.length > 0 || lazyExpandable,
  );
  return (
    <div className="working-line-wrap">
      <ThinkingState
        status={status}
        title="Thinking"
        doneLabel="Thought"
        errorLabel={stoppedLabel ?? (isRunFailed ? "Run failed" : "Stopped")}
        startedAt={isActive ? startedAt : undefined}
        durationMs={!isActive ? durationMs : undefined}
        headerMeta={headerMeta}
        announce={isActive}
        steps={thinkingSteps}
        variant="minimal"
        defaultOpen={isActive}
        collapseOnDone
        onOpenChange={onOpenChange}
        actions={runActions(onDetails, isActive ? onCancel : undefined, extraActions)}
      >
        {hasExtraBody && (
          <div className="flex flex-col gap-2">
            {loadingSteps && !hasSubagents && inspectableSteps.length === 0 && (
              <div className="text-[12px] text-muted-foreground">Loading steps…</div>
            )}
            {!loadingSteps &&
              stepsUnavailable &&
              !hasSubagents &&
              !writingPreview &&
              !hasThinkingText &&
              inspectableSteps.length === 0 && (
                <div className="text-[12px] text-muted-foreground">Steps unavailable for this run.</div>
              )}
            {!loadingSteps &&
              !stepsUnavailable &&
              lazyExpandable &&
              !hasSubagents &&
              !writingPreview &&
              !hasThinkingText &&
              inspectableSteps.length === 0 && (
                <div className="text-[12px] text-muted-foreground">No recorded tool steps for this run.</div>
              )}
            {hasSubagents && (
              <div className="run-trace" data-testid="conclave-run-trace">
                {subagentRuns.map((run) => (
                  <SubagentCard
                    key={run.id}
                    run={run}
                    open={subagentOpen}
                    silent
                    showFailures={isRunFailed}
                  />
                ))}
              </div>
            )}

            {writingPreview && (
              <pre className="writing-preview" data-testid="conclave-writing-preview" aria-live="off">
                <code>{writingPreview}</code>
              </pre>
            )}

            {hasThinkingText && (
              <ThinkingLine text={thinkingText} live={isActive && draftPhase === "thinking"} nested />
            )}

            {inspectableSteps.length > 0 && (
              <ToolDetailsToggle
                rootTaskId={rootTaskId}
                subagents={subagents}
                hasSubagents={hasSubagents}
                showToolDetails={showToolDetails}
                setShowToolDetails={setShowToolDetails}
                inspectableSteps={inspectableSteps}
              />
            )}
          </div>
        )}
      </ThinkingState>
    </div>
  );
}
