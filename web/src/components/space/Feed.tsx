import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  GitBranch,
  GitFork,
  MessageSquare,
  Pin,
  RotateCcw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  X,
} from "lucide-react";
import { type ReactVirtualizer, useVirtualizer } from "@tanstack/react-virtual";
import { motion } from "motion/react";
import {
  type JSX,
  type Dispatch,
  type ForwardedRef,
  forwardRef,
  Fragment,
  type Key,
  lazy,
  memo,
  type SetStateAction,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { toast } from "sonner";

import { CodeBlock as AffectCodeBlock } from "@/components/affectui/code-block";
import { Spinner } from "@/components/affectui/spinner";
import { ThinkingState } from "@/components/affectui/thinking-state";
import { modeLabel } from "@/lib/agent-modes";
import {
  api,
  ApiError,
  formatModelShortName,
  THINKING_LABELS,
  type Approval,
  type Artifact,
  type ChartSpec,
  type Message,
  type ModelsCatalog,
  type Person,
  type RoomMemory,
  type SourceCitation,
  type StreamDraft,
  type ThinkingLevel,
} from "@/lib/api";
import { calculationsOf, type HouseFigure, type Calculation } from "@/lib/calculations";
import { parseChartSpec } from "@/lib/chart-spec";
import { type CitationIndex, indexCitations, withSourceList } from "@/lib/citations";
import { useFeature } from "@/lib/feature-flags";
import { useShowAgentSteps } from "@/lib/preferences";
import type { AgentQuestion } from "@/lib/questions";
import { isDiagramArtifact } from "@/lib/diagrams";
import { fromActivity, fromTaskStep, mergeSteps } from "@/lib/run-steps";
import {
  getRunSnapshot,
  isRunUnavailable,
  markRunStepsRequested,
  useRunState,
  useRunUnavailable,
  wereRunStepsRequested,
} from "@/lib/run-store";
import { isScenarioArtifact } from "@/lib/scenarios";
import { useSpace } from "@/lib/space-context";
import {
  cn,
  dateTime,
  formatApprovalAction,
  formatBytes,
  nameOf,
  stageWords,
  time,
  type GroupedCitation,
} from "@/lib/utils";
import { DiagramChatCard } from "../diagrams/DiagramCard";
import { PageCards } from "../pages/PageCards";
import { ScenarioChatCard } from "../scenarios/ScenarioCard";
import { MessageActionSlots, MessageStatusSlots } from "../slots/message-slots";
import { Menu, MenuItem, MenuSlotContext } from "../ui/Menu";
import { Avatar, Badge, Button } from "../ui/primitives";
import { MessageVerificationScope } from "../verification/ClaimHighlightContext";
import { computeOutdatedSources, type OutdatedSourceNotice } from "../verification/ProofContext";
import { SendCheckPanel } from "../verification/SendCheckPanel";
import type { CitationTarget } from "@/lib/cite-locate";
import { useAnswerRefs } from "./useAnswerRefs";
import { Markdown, type SourceRef } from "../viewers/Markdown";

const InlineChart = lazy(() => import("../viewers/InlineChart").then((m) => ({ default: m.InlineChart })));
import { CalculationDialog, CalculationStrip, HouseFigureNotes } from "./CalculationProof";
import { CiteStrip } from "./CiteStrip";
import { QuestionCard } from "./QuestionCard";
import { ResetPythonButton } from "./ResetPythonButton";
import { QuietRunLine, RunThinkingTrace, ThinkingLine } from "./RunTrace";

const TERMINAL = ["done", "completed", "failed", "cancelled", "canceled"];

export function InlineImageCard({
  artifactId,
  name,
  onOpen,
}: {
  artifactId: string;
  name: string;
  onOpen: (id: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    void api
      .artifactBytes(artifactId)
      .then(({ bytes, contentType }) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: contentType || "image/png" }));
        setUrl(objectUrl);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [artifactId]);

  if (failed) return null;
  return (
    <div className="inline-img-card" onClick={() => onOpen(artifactId)}>
      {url ? (
        <img src={url} alt={name} />
      ) : (
        <div className="lbl" style={{ padding: 12 }}>
          Loading {name}…
        </div>
      )}
      <div className="inline-img-cap">
        <span>{name}</span>
        <span className="lbl">Open</span>
      </div>
    </div>
  );
}

export function LiveStreamCard({
  draft,
  startedAt,
  files,
  showSteps = true,
  onOpenTask,
  onCancel,
}: {
  draft: StreamDraft;
  startedAt?: string;
  files?: Artifact[];
  showSteps?: boolean;
  onOpenTask?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
}) {
  const steps = useMemo(() => draft.activities.map(fromActivity), [draft.activities]);
  const quiet = !useShowAgentSteps();
  const runStartedAt = startedAt ?? draft.started_at;
  const cancel = onCancel ? () => onCancel(draft.task_id) : undefined;

  if (!showSteps && !draft.text && draft.steers.length === 0) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={cn("ai-turn", showSteps && "stream-live-shell")}
      data-testid="conclave-stream-card"
    >
      {showSteps && quiet && <QuietRunLine steps={steps} startedAt={runStartedAt} onCancel={cancel} />}
      {showSteps && !quiet && (
        <RunThinkingTrace
          steps={steps}
          rootTaskId={draft.task_id}
          subagents={draft.subagents}
          draft={draft}
          files={files}
          startedAt={runStartedAt}
          isActive
          runOutcome="running"
          onDetails={onOpenTask ? () => onOpenTask(draft.task_id) : undefined}
          onCancel={cancel}
        />
      )}
      {draft.text && (
        <div className="ai-body">
          <Markdown content={draft.text} streaming hideIds />
        </div>
      )}
      {draft.steers.length > 0 && (
        <div className="steer-pill-list">
          {draft.steers.map((st) => (
            <motion.div
              key={st.steer_id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              className={cn("steer-bubble", st.applied ? "applied" : "unread")}
            >
              <span className="lbl" style={{ fontWeight: 600 }}>
                {st.mode === "follow_up" ? "Follow-up" : "Steer"} ({st.author}):
              </span>{" "}
              <span>{st.text}</span>{" "}
              <Badge variant={st.applied ? "success" : "warning"} live={!st.applied}>
                {st.applied ? "Read by agent" : "Queued"}
              </Badge>
            </motion.div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

export function TaskRun({
  taskId,
  startedAt,
  knownStatus,
  knownDurationMs,
  draft,
  files,
  inThread = false,
  threadRootId,
  onOpenTask,
  onCancel,
}: {
  taskId: string;
  startedAt?: string;
  knownStatus?: string;
  knownDurationMs?: number;
  draft?: StreamDraft;
  files?: Artifact[];
  inThread?: boolean;
  threadRootId?: string | null;
  onOpenTask?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
}) {
  const { spaceId } = useSpace();
  const quiet = !useShowAgentSteps();
  const [lastDraft, setLastDraft] = useState(draft);
  if (draft && draft !== lastDraft) setLastDraft(draft);
  const [requestedTaskId, setRequestedTaskId] = useState<string | null>(() =>
    wereRunStepsRequested(taskId) ? taskId : null,
  );
  const stepsRequested = requestedTaskId === taskId || wereRunStepsRequested(taskId);

  const isKnownFinished = Boolean(knownStatus && TERMINAL.includes(knownStatus));
  const needsLiveSettle = Boolean(draft || lastDraft);
  const hasCachedSnapshot = Boolean(getRunSnapshot(taskId));
  const shouldFetchRun =
    !isKnownFinished || (!quiet && (needsLiveSettle || inThread || hasCachedSnapshot || stepsRequested));

  const run = useRunState(shouldFetchRun ? taskId : undefined, {
    active: !isKnownFinished,
    streaming: Boolean(draft),
    settle: isKnownFinished && (needsLiveSettle || stepsRequested),
    initialDelayMs: isKnownFinished && !inThread && !stepsRequested ? 180 : undefined,
  });
  const runUnavailable =
    useRunUnavailable(shouldFetchRun ? taskId : undefined) || (shouldFetchRun && isRunUnavailable(taskId));

  const resolvedStatus =
    run && TERMINAL.includes(run.status)
      ? run.status
      : (knownStatus ?? run?.status ?? (lastDraft ? "running" : undefined));
  const isActive = Boolean(resolvedStatus) && !TERMINAL.includes(resolvedStatus!);
  const savedSteps = run?.workflow?.steps;
  const liveActivities = lastDraft?.activities;
  const steps = useMemo(
    () => mergeSteps((savedSteps ?? []).map(fromTaskStep), (liveActivities ?? []).map(fromActivity), taskId),
    [savedSteps, liveActivities, taskId],
  );
  if (!resolvedStatus) return null;

  const stopped =
    resolvedStatus === "failed" ? "Run failed" : resolvedStatus.startsWith("cancel") ? "Run stopped" : null;
  if (quiet && !isActive && !stopped) return null;
  const runOutcome = isActive
    ? "running"
    : resolvedStatus === "failed"
      ? "failed"
      : resolvedStatus.startsWith("cancel")
        ? "cancelled"
        : "done";
  const resetPython =
    !isActive && steps.some((s) => s.tool.startsWith("sandbox.")) ? (
      <ResetPythonButton spaceId={spaceId} threadRootId={threadRootId} compact />
    ) : undefined;

  const shared = {
    steps,
    startedAt: isActive ? (startedAt ?? lastDraft?.started_at) : undefined,
    durationMs: !isActive ? (run?.usage?.latency_ms ?? knownDurationMs) : undefined,
    stoppedLabel: stopped,
    onDetails: onOpenTask ? () => onOpenTask(taskId) : undefined,
    onCancel: onCancel ? () => onCancel(taskId) : undefined,
  };
  const lazyExpandable = isKnownFinished && !quiet && (!run || stepsRequested) && !needsLiveSettle;
  const loadingSteps = stepsRequested && !run && !runUnavailable;

  return (
    <div className={cn("ai-turn task-run", isActive && "stream-live-shell")}>
      {quiet ? (
        <QuietRunLine {...shared} />
      ) : (
        <RunThinkingTrace
          {...shared}
          rootTaskId={taskId}
          subagents={lastDraft?.subagents}
          draft={lastDraft}
          files={files}
          isActive={isActive}
          runOutcome={runOutcome}
          extraActions={resetPython}
          lazyExpandable={lazyExpandable}
          loadingSteps={loadingSteps}
          stepsUnavailable={stepsRequested && runUnavailable}
          onOpenChange={(open) => {
            if (open && !stepsRequested) {
              markRunStepsRequested(taskId);
              setRequestedTaskId(taskId);
            }
          }}
        />
      )}
    </div>
  );
}

function settledWords(a: Approval): string {
  const by = [...(a.stages ?? [])].reverse().find((s) => s.decided_by)?.decided_by;
  if (a.status === "expired") return "This request has expired.";
  if (a.status === "cancelled") return "This request is no longer needed.";
  return `This was already ${a.status}${by ? ` by ${by}` : ""}.`;
}

function useApprovalDecision(
  approval: Approval,
  onDecided: ((updated: Approval) => void) | undefined,
  setLocalReason: Dispatch<SetStateAction<string | null | undefined>>,
  setLocalStatus: Dispatch<SetStateAction<string>>,
) {
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const decide = async (allow: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await api.decide(approval.approval_id, allow, reason);
      const recorded = allow
        ? updated.status === "approved" ||
          (updated.status === "pending" && (updated.current_stage ?? 0) > (approval.current_stage ?? 0))
        : updated.status === "declined" || updated.status === "denied";
      setLocalStatus(updated.status);
      setLocalReason(updated.decision_reason ?? (recorded ? reason.trim() || null : null));
      setReason("");
      if (recorded) toast.success(allow ? "Approval recorded" : "Action declined");
      else
        toast.error(
          `${updated.status === "pending" ? "This is still waiting." : settledWords(updated)} Your decision was not recorded.`,
        );
      onDecided?.(updated);
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision");
      if (err instanceof ApiError && err.status === 409) {
        const now = await api.approval(approval.approval_id).catch(() => null);
        if (now) {
          setLocalStatus(now.status);
          setLocalReason(now.decision_reason);
          if (now.status !== "pending") onDecided?.(now);
        }
      }
    } finally {
      setBusy(false);
    }
  };
  return { busy, reason, setReason, decide };
}

type ApprovalCardHeadProps = {
  approval: Approval;
  localStatus: string;
  title: string;
  isPending: boolean;
  setPreviewOpen: Dispatch<SetStateAction<boolean>>;
  isApproved: boolean;
  isRejected: boolean;
};

function ApprovalCardHead({
  approval,
  localStatus,
  title,
  isPending,
  setPreviewOpen,
  isApproved,
  isRejected,
}: ApprovalCardHeadProps) {
  return (
    <div className="approval-card-head">
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span
          className={cn(
            "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border",
            isApproved
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : isRejected
                ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
          )}
        >
          {isApproved ? (
            <ShieldCheck size={14} />
          ) : isRejected ? (
            <ShieldX size={14} />
          ) : (
            <ShieldAlert size={14} />
          )}
        </span>
        <strong style={{ fontSize: 13.5 }}>{title}</strong>
        {localStatus && (
          <Badge live={isPending} variant={isApproved ? "success" : isRejected ? "destructive" : "warning"}>
            {localStatus}
          </Badge>
        )}
        {approval.expires_at && isPending && (
          <Badge variant="outline">
            <Clock size={10} /> Expires {dateTime(approval.expires_at)}
          </Badge>
        )}
        {approval.space_name && <span className="lbl">in {approval.space_name}</span>}
      </div>
      <button type="button" className="link-btn" onClick={() => setPreviewOpen(true)}>
        Details
      </button>
    </div>
  );
}

type ConfirmationFieldsProps = {
  confirm: { fields: [string, string][]; text: string; link?: { label: string; href: string } };
};

function ConfirmationFields({ confirm }: ConfirmationFieldsProps) {
  return (
    <div style={{ fontSize: 13, marginTop: 8 }}>
      <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "2px 12px", margin: 0 }}>
        {confirm.fields.map(([name, value]) => (
          <Fragment key={name}>
            <dt className="lbl">{name}</dt>
            <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{value}</dd>
          </Fragment>
        ))}
      </dl>
      <div
        tabIndex={0}
        role="group"
        aria-label="Full text"
        style={{
          marginTop: 8,
          maxHeight: 280,
          overflowY: "auto",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        }}
      >
        {confirm.text}
      </div>
      {confirm.link?.href.startsWith("/") && (
        <a className="link-btn" href={confirm.link.href} target="_blank" rel="noreferrer">
          {confirm.link.label}
        </a>
      )}
    </div>
  );
}

type ApprovalDecisionFormProps = {
  paused: boolean;
  confirming: boolean;
  approvalDecision: ReturnType<typeof useApprovalDecision>;
  sendCheckBlocked: boolean;
  blockTitle: "Must pass source verification before approving" | undefined;
};

function ApprovalDecisionForm({
  paused,
  confirming,
  approvalDecision,
  sendCheckBlocked,
  blockTitle,
}: ApprovalDecisionFormProps) {
  const { busy, reason, setReason, decide } = approvalDecision;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
      <input
        type="text"
        className="version-select"
        style={{ width: "100%", fontSize: 12.5 }}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Optional written rationale for audit log…"
        aria-label="Approval decision rationale"
      />
      <div style={{ display: "flex", gap: 8 }}>
        <Button
          size="sm"
          variant="accent"
          disabled={busy || paused || sendCheckBlocked}
          title={blockTitle}
          onClick={() => void decide(true)}
        >
          {busy ? <Spinner size={12} /> : <Check size={13} />}
          {busy ? "Working…" : confirming ? "Confirm" : "Approve"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void decide(false)}>
          <X size={13} />
          Decline
        </Button>
      </div>
    </div>
  );
}

type ApprovalPayloadDetailsProps = {
  approval: Approval;
  paused: boolean;
  title: string;
  showDecision: boolean;
  busy: boolean;
  decide: (allow: boolean) => Promise<void>;
  setPreviewOpen: Dispatch<SetStateAction<boolean>>;
  sendCheckBlocked: boolean;
  blockTitle: "Must pass source verification before approving" | undefined;
};

function ApprovalPayloadDetails({
  approval,
  paused,
  title,
  showDecision,
  busy,
  decide,
  setPreviewOpen,
  sendCheckBlocked,
  blockTitle,
}: ApprovalPayloadDetailsProps) {
  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Approval payload details"
      onClick={() => setPreviewOpen(false)}
    >
      <div className="dialog" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 10,
          }}
        >
          <strong>{title}</strong>
          <Button size="icon" variant="ghost" onClick={() => setPreviewOpen(false)}>
            <X size={14} />
          </Button>
        </div>
        <div className="lbl" style={{ marginBottom: 8 }}>
          Tool: <code>{approval.tool}</code> · Approval ID: <code>{approval.approval_id}</code>
        </div>
        <AffectCodeBlock
          code={JSON.stringify(approval.summary, null, 2)}
          language="json"
          filename={`${approval.tool || "approval"}.json`}
          showLineNumbers
          maxHeight={360}
        />
        {showDecision && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || paused}
              onClick={() => {
                setPreviewOpen(false);
                void decide(false);
              }}
            >
              Decline
            </Button>
            <Button
              size="sm"
              variant="accent"
              disabled={busy || paused || sendCheckBlocked}
              title={blockTitle}
              onClick={() => {
                setPreviewOpen(false);
                void decide(true);
              }}
            >
              Approve
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ApprovalCard({
  approval,
  compact = false,
  canDecide = true,
  paused = false,
  onDecided,
}: {
  approval: Approval;
  compact?: boolean;
  canDecide?: boolean;
  paused?: boolean;
  onDecided?: (updated: Approval) => void;
}) {
  const [localReason, setLocalReason] = useState<string | null | undefined>(approval.decision_reason);
  const [localStatus, setLocalStatus] = useState(approval.status);
  useEffect(() => {
    setLocalStatus(approval.status);
    setLocalReason(approval.decision_reason);
  }, [approval.status, approval.decision_reason]);
  const title = formatApprovalAction(approval.summary?.action, approval.tool);
  const detailText = approval.summary?.preview || approval.summary?.reason || approval.summary?.subject || "";
  const isPending = localStatus === "pending";
  const showDecision = isPending && canDecide;
  const stages = approval.stages ?? [];
  const confirm = approval.summary?.confirm as
    { fields: [string, string][]; text: string; link?: { label: string; href: string } } | undefined;
  const confirming = Boolean(confirm) && (approval.current_stage ?? 0) === 0;
  const approvalDecision = useApprovalDecision(approval, onDecided, setLocalReason, setLocalStatus);
  const { busy, decide } = approvalDecision;
  const [previewOpen, setPreviewOpen] = useState(false);
  const [sendCheckBlocked, setSendCheckBlocked] = useState(false);
  if (approval.summary?.scoped) {
    const waitsFor = approval.summary.waiting_for ? String(approval.summary.waiting_for) : "";
    return (
      <div
        className={cn("approval-card", compact && "is-compact")}
        data-testid="conclave-approval-waiting"
        style={{ fontSize: 13 }}
      >
        <span className="lbl">
          {waitsFor ? `Waiting for ${waitsFor} to answer` : "No longer waiting for an answer"}
        </span>
      </div>
    );
  }
  const isApproved = localStatus === "approved";
  const isRejected = localStatus === "denied" || localStatus === "declined" || localStatus === "expired";
  const blockTitle = sendCheckBlocked ? "Must pass source verification before approving" : undefined;
  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        "approval-card approval-card-enhanced",
        compact && "is-compact",
        isPending && "is-pending",
        isApproved && "is-approved",
        isRejected && "is-declined",
      )}
      data-testid="conclave-approval-card"
    >
      <ApprovalCardHead
        approval={approval}
        localStatus={localStatus}
        title={title}
        isPending={isPending}
        setPreviewOpen={setPreviewOpen}
        isApproved={isApproved}
        isRejected={isRejected}
      />

      {confirm && <ConfirmationFields confirm={confirm} />}
      {!confirm && detailText && (
        <div style={{ fontSize: 13, marginTop: 6, color: "var(--soft)" }}>{String(detailText)}</div>
      )}

      <SendCheckPanel
        kind="approval"
        subjectId={approval.approval_id}
        spaceId={approval.space_id}
        tool={approval.tool}
        isPending={isPending}
        onBlockingChange={setSendCheckBlocked}
      />

      {localReason && localStatus && !isPending && (
        <div className="lbl" style={{ marginTop: 6 }}>
          Decision rationale: <em>{localReason}</em>
        </div>
      )}

      {stages.length > 1 && (
        <div className="approval-stage-rail">
          {stages.map((st, idx) => {
            const ok = st.status === "approved";
            const bad = st.status === "denied" || st.status === "declined";
            const cur = !ok && !bad && idx === (approval.current_stage ?? 0);
            return (
              <Badge
                key={idx}
                live={cur && isPending}
                variant={ok ? "success" : bad ? "destructive" : cur ? "warning" : "outline"}
              >
                {ok && <CheckCircle2 size={10} />}
                Stage {idx + 1}: {stageWords(st)}
                {st.status ? ` · ${st.status}` : ""}
                {st.reason ? ` — "${st.reason}"` : ""}
              </Badge>
            );
          })}
        </div>
      )}

      {showDecision && (
        <ApprovalDecisionForm
          paused={paused}
          confirming={confirming}
          approvalDecision={approvalDecision}
          sendCheckBlocked={sendCheckBlocked}
          blockTitle={blockTitle}
        />
      )}

      {previewOpen && (
        <ApprovalPayloadDetails
          approval={approval}
          paused={paused}
          title={title}
          showDecision={showDecision}
          busy={busy}
          decide={decide}
          setPreviewOpen={setPreviewOpen}
          sendCheckBlocked={sendCheckBlocked}
          blockTitle={blockTitle}
        />
      )}
    </motion.div>
  );
}

function FeedApproval({
  message,
  approvals,
  taskStatus,
  compact,
  onDecided,
}: {
  message: Message;
  approvals: Approval[];
  taskStatus?: string;
  compact?: boolean;
  onDecided?: (updated: Approval) => void;
}) {
  const body = message.body ?? {};
  const approvalId = typeof body.approval_id === "string" ? body.approval_id : "";
  const live = approvals.find((a) => a.approval_id === approvalId);
  const isLive = Boolean(live);
  const [known, setKnown] = useState<Approval | null>(null);
  const settledRef = useRef(false);

  useEffect(() => {
    if (!approvalId || isLive || settledRef.current) return;
    let alive = true;
    api
      .approval(approvalId)
      .then((a) => {
        if (alive) {
          settledRef.current = a.status !== "pending";
          setKnown(a);
        }
      })
      .catch((err) => {
        if (alive && err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          settledRef.current = true;
          setKnown(null);
        }
      });
    return () => {
      alive = false;
    };
  }, [approvalId, isLive, approvals, taskStatus]);

  const over = Boolean(taskStatus && TERMINAL.includes(taskStatus));
  const approval: Approval = live ?? {
    approval_id: approvalId || message.message_id,
    task_id: message.task_id ?? "",
    space_id: typeof body.space_id === "string" ? body.space_id : undefined,
    approver: String(body.approver ?? ""),
    tool: known?.tool ?? String(body.tool ?? ""),
    summary: body.scoped
      ? (known?.summary ?? { scoped: true, waiting_for: over ? null : body.waiting_for })
      : ((body.summary as Record<string, any>) ?? body),
    status: known?.status ?? String(body.status ?? ""),
    stages: known?.stages ?? body.stages,
    current_stage: known?.current_stage ?? body.current_stage,
    expires_at: known?.expires_at ?? body.expires_at ?? null,
    decision_reason: known?.decision_reason ?? body.decision_reason ?? null,
  };
  return (
    <ApprovalCard
      approval={approval}
      compact={compact}
      canDecide={isLive}
      onDecided={(updated) => {
        settledRef.current = updated.status !== "pending";
        setKnown(updated);
        onDecided?.(updated);
      }}
    />
  );
}

function ThreadSummaryBar({
  message,
  people,
  unread,
  onOpen,
}: {
  message: Message;
  people: Person[];
  unread?: boolean;
  onOpen: (m: Message) => void;
}) {
  const count = message.reply_count ?? 0;
  if (count <= 0) return null;
  const lastAuthor = message.last_reply_by
    ? message.last_reply_by.startsWith("agent")
      ? "Agent"
      : nameOf(people, message.last_reply_by)
    : null;
  return (
    <button
      type="button"
      className="thread-summary-bar"
      data-testid={`thread-summary-${message.message_id}`}
      onClick={() => onOpen(message)}
    >
      <MessageSquare size={12} style={{ color: "var(--brand-accent)" }} />
      <strong>
        {count} {count === 1 ? "reply" : "replies"}
      </strong>
      {lastAuthor && (
        <span className="lbl">
          Last reply by {lastAuthor}
          {message.last_reply_at ? ` · ${time(message.last_reply_at)}` : ""}
        </span>
      )}
      {unread && <span className="unread-dot" aria-label="Unread replies" />}
    </button>
  );
}

function ActBtn({
  icon,
  label,
  title,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  title?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn("ai-act-btn is-icon", active && "is-active")}
      title={title ?? label}
      aria-pressed={active}
      onClick={onClick}
    >
      {icon}
      <span className="sr-only">{label}</span>
    </button>
  );
}

type UseAnswerSourcesOptions = {
  message: Message;
  files: Artifact[];
  onInspectCitation: ((target: CitationTarget) => void) | undefined;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  text: string;
};

function useAnswerSources({
  message,
  files,
  onInspectCitation,
  onOpenArtifact,
  text,
}: UseAnswerSourcesOptions) {
  const sources: SourceCitation[] = Array.isArray(message.body?.sources) ? message.body.sources : [];
  const artifacts = useMemo<Artifact[]>(() => {
    const raw = Array.isArray(message.body?.artifacts) ? message.body.artifacts : [];
    if (!raw.length) return [];
    const byId = new Map(files.map((f) => [f.artifact_id, f]));
    const out: Artifact[] = [];
    for (const item of raw) {
      if (typeof item === "string" && item.trim()) {
        out.push(
          byId.get(item) ?? {
            artifact_id: item,
            name: item,
            kind: "file",
            size_bytes: null,
            created_at: message.created_at,
            task_id: message.task_id,
          },
        );
      } else if (item && typeof item === "object" && typeof item.artifact_id === "string") {
        const found = byId.get(item.artifact_id);
        out.push(
          found
            ? {
                ...found,
                ...item,
                name: item.name || found.name,
                title: item.title || found.title,
                version: item.version ?? found.version,
                size_bytes: item.size_bytes ?? found.size_bytes,
                render_mode: item.render_mode || found.render_mode,
                inline_content: item.inline_content ?? found.inline_content,
              }
            : item,
        );
      }
    }
    return out;
  }, [message.body?.artifacts, message.created_at, message.task_id, files]);
  const citations = useMemo(() => indexCitations(text, sources, files), [text, sources, files]);
  const outdatedFiles = useMemo<OutdatedSourceNotice[]>(
    () => computeOutdatedSources(citations, files, message.created_at),
    [citations, files, message.created_at],
  );
  const { showCitations, targetOf, refOf } = useAnswerRefs(
    message,
    citations,
    files,
    artifacts,
    onInspectCitation,
    onOpenArtifact,
  );
  const calculations = useMemo(() => calculationsOf(message.body), [message.body]);
  const [openRun, setOpenRun] = useState<Calculation | null>(null);
  const sourceRef = useCallback(
    (id: string): SourceRef | null => {
      const at = calculations.runs.findIndex((c) => c.run_id === id);
      if (at >= 0) {
        const run = calculations.runs[at]!;
        return {
          n: at + 1,
          kind: "calculation",
          label: `${run.title} v${run.version}`,
          open: () => setOpenRun(run),
        };
      }
      return refOf(id);
    },
    [calculations, refOf],
  );
  const inlineCharts = useMemo(() => {
    const out: { id: string; spec: ChartSpec }[] = [];
    for (const a of artifacts) {
      if (
        (a.render_mode === "chart" || a.kind === "chart" || a.name?.endsWith(".chart.json")) &&
        a.inline_content
      ) {
        const spec = parseChartSpec(a.inline_content);
        if (spec) out.push({ id: a.artifact_id, spec });
      }
    }
    return out;
  }, [artifacts]);
  return {
    artifacts,
    citations,
    outdatedFiles,
    showCitations,
    targetOf,
    calculations,
    openRun,
    setOpenRun,
    sourceRef,
    inlineCharts,
  };
}

type UseAnswerFilesOptions = {
  message: Message;
  files: Artifact[];
  modelsCatalog: ModelsCatalog | undefined;
  text: string;
  answerSources: ReturnType<typeof useAnswerSources>;
};

function useAnswerFiles({ message, files, modelsCatalog, text, answerSources }: UseAnswerFilesOptions) {
  const { artifacts, citations, showCitations } = answerSources;

  const nonScenarioArtifacts = useMemo(
    () => artifacts.filter((a) => !isScenarioArtifact(a) && !isDiagramArtifact(a)),
    [artifacts],
  );
  const inlineImages = useMemo(
    () =>
      artifacts.filter(
        (a) =>
          a.render_mode === "image" || a.kind === "image" || /\.(png|jpe?g|webp|gif)$/i.test(a.name || ""),
      ),
    [artifacts],
  );
  const [copied, setCopied] = useState(false);
  const copyAnswer = async () => {
    try {
      const named = withSourceList(text, citations, showCitations).replace(
        /`(art_\w+)`/g,
        (whole, id: string) => {
          const file = artifacts.find((a) => a.artifact_id === id) ?? files.find((f) => f.artifact_id === id);
          return file ? file.title || file.name : whole;
        },
      );
      await navigator.clipboard.writeText(named);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };
  const rawModel = String(message.body?.model_used || message.body?.model_id || "");
  const rawThinking = String(message.body?.thinking_level || "") as ThinkingLevel | "";
  const rawUsage = message.body?.usage as
    { total_tokens?: number; cost_usd?: number; latency_ms?: number } | undefined;
  const turnModelMeta = useMemo(
    () =>
      [
        rawModel ? formatModelShortName(rawModel, modelsCatalog) : "",
        rawThinking && rawThinking in THINKING_LABELS ? `Thinking: ${THINKING_LABELS[rawThinking]}` : "",
        rawUsage?.total_tokens ? `${rawUsage.total_tokens.toLocaleString()} tok` : "",
        rawUsage?.cost_usd ? `$${rawUsage.cost_usd.toFixed(4)}` : "",
        rawUsage?.latency_ms ? `${(rawUsage.latency_ms / 1000).toFixed(1)}s` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    [rawModel, rawThinking, rawUsage, modelsCatalog],
  );
  return { nonScenarioArtifacts, inlineImages, copied, copyAnswer, turnModelMeta };
}

type ArtifactChipsProps = {
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  nonScenarioArtifacts: Artifact[];
};

function ArtifactChips({ onOpenArtifact, nonScenarioArtifacts }: ArtifactChipsProps) {
  return (
    <div className="artifact-chips">
      {nonScenarioArtifacts.map((a) =>
        a.removed ? (
          <div key={a.artifact_id} className="artifact-chip opacity-60">
            <span className="artifact-chip-main">
              <FileText size={13} className="shrink-0" />
              <span className="truncate" style={{ minWidth: 0, flex: "1 1 auto" }}>
                {a.title || a.name} · Removed
              </span>
            </span>
          </div>
        ) : (
          <div key={a.artifact_id} className="artifact-chip">
            <button
              type="button"
              className="artifact-chip-main"
              title={a.title || a.name}
              onClick={() => onOpenArtifact?.(a.artifact_id)}
            >
              <FileText size={13} className="text-blue-500 shrink-0" />
              <span className="truncate" style={{ minWidth: 0, flex: "1 1 auto" }}>
                {a.title || a.name}
              </span>
              {a.version && (
                <Badge variant="outline" className="shrink-0">
                  v{a.version}
                </Badge>
              )}
              {a.size_bytes ? <span className="lbl shrink-0">{formatBytes(a.size_bytes)}</span> : null}
            </button>
            <button
              type="button"
              className="artifact-chip-dl"
              title={`Download ${a.name}`}
              aria-label={`Download ${a.name}`}
              onClick={() => void api.download(a)}
            >
              <Download size={12} />
            </button>
          </div>
        ),
      )}
    </div>
  );
}

type CorrectionWarningProps = { message: Message };

function CorrectionWarning({ message }: CorrectionWarningProps) {
  return (
    <div
      className="alert-box"
      role="status"
      data-testid="correction-warning-chip"
      style={{ marginTop: 8, fontSize: 12.5, padding: "8px 10px" }}
    >
      <strong>Standing correction notice:</strong>{" "}
      {(
        message.body.correction_warnings as Array<{
          memory_id?: string;
          title?: string;
          detail?: string;
        }>
      )
        .map(
          (w) =>
            [w.title, w.detail].filter(Boolean).join(" — ") ||
            "An active session correction was not fully reflected.",
        )
        .join(" · ")}
    </div>
  );
}

type AnswerActionBarProps = {
  message: Message;
  pinnedMemory: RoomMemory | undefined;
  inThread: boolean;
  onOpenThread: ((message: Message) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onShare: ((message: Message) => void) | undefined;
  onDiverge: ((message: Message) => void) | undefined;
  onLineage: ((message: Message) => void) | undefined;
  onRerun: ((message: Message) => void) | undefined;
  answerFiles: ReturnType<typeof useAnswerFiles>;
  setMenuSlot: Dispatch<SetStateAction<HTMLElement | null>>;
};

function AnswerActionBar({
  message,
  pinnedMemory,
  inThread,
  onOpenThread,
  onPin,
  onUnpin,
  onShare,
  onDiverge,
  onLineage,
  onRerun,
  answerFiles,
  setMenuSlot,
}: AnswerActionBarProps) {
  const { copied, copyAnswer, turnModelMeta } = answerFiles;

  return (
    <div className="ai-actions">
      <ActBtn
        icon={copied ? <Check size={14} /> : <Copy size={14} />}
        label={copied ? "Copied" : "Copy"}
        onClick={() => void copyAnswer()}
      />
      {!inThread && onOpenThread && (
        <ActBtn
          icon={<MessageSquare size={14} />}
          label={`Reply${message.reply_count ? ` (${message.reply_count})` : ""}`}
          onClick={() => onOpenThread(message)}
        />
      )}
      {onShare && <ActBtn icon={<Share2 size={14} />} label="Share" onClick={() => onShare(message)} />}
      {!inThread && onRerun && (message.task_id || message.body?.origin_prompt) && (
        <ActBtn
          icon={<RotateCcw size={14} />}
          label={message.body?.origin_space_id ? "Re-run in room" : "Regenerate"}
          onClick={() => onRerun(message)}
        />
      )}
      {pinnedMemory && onUnpin && (
        <ActBtn
          icon={<Pin size={14} />}
          label="Pinned"
          title="Pinned for the agents. Click to unpin."
          active
          onClick={() => onUnpin(pinnedMemory.memory_id)}
        />
      )}
      <Menu label="More actions" slotRef={setMenuSlot}>
        {onPin && !pinnedMemory && (
          <MenuItem
            icon={<Pin size={14} />}
            title="Agents in this room will keep this message in mind"
            onClick={() => onPin(message)}
          >
            Pin for the agents
          </MenuItem>
        )}
        {!inThread && onDiverge && (
          <MenuItem
            icon={<GitBranch size={14} />}
            title="Start a private chat from this point"
            onClick={() => onDiverge(message)}
          >
            Branch into a new chat
          </MenuItem>
        )}
        {onLineage && (
          <MenuItem icon={<GitFork size={14} />} onClick={() => onLineage(message)}>
            See how it was made
          </MenuItem>
        )}
      </Menu>
      <MessageActionSlots message={message} />
      <span className="turn-model-meta">
        {[time(message.created_at), turnModelMeta].filter(Boolean).join(" · ")}
      </span>
    </div>
  );
}

type AnswerBodyProps = {
  message: Message;
  people: Person[];
  pinnedMemory: RoomMemory | undefined;
  focused: boolean | undefined;
  threadUnread: boolean | undefined;
  inThread: boolean;
  onInspectCitation: ((target: CitationTarget) => void) | undefined;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onOpenThread: ((message: Message) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onShare: ((message: Message) => void) | undefined;
  onDiverge: ((message: Message) => void) | undefined;
  onLineage: ((message: Message) => void) | undefined;
  onRerun: ((message: Message) => void) | undefined;
  showAgentSteps: boolean;
  canInlineVisuals: boolean;
  text: string;
  answerSources: ReturnType<typeof useAnswerSources>;
  targetOf: (
    g: GroupedCitation,
    source?: SourceCitation,
    claimContext?: string,
    exact?: boolean,
  ) => CitationTarget;
  scenarioArtifacts: Artifact[];
  diagramArtifacts: Artifact[];
  answerFiles: {
    nonScenarioArtifacts: Artifact[];
    inlineImages: Artifact[];
    copied: boolean;
    copyAnswer: () => Promise<void>;
    turnModelMeta: string;
  };
  menuSlot: HTMLElement | null;
  setMenuSlot: Dispatch<SetStateAction<HTMLElement | null>>;
};

function AnswerBody({
  message,
  people,
  pinnedMemory,
  focused,
  threadUnread,
  inThread,
  onInspectCitation,
  onOpenArtifact,
  onOpenThread,
  onPin,
  onUnpin,
  onShare,
  onDiverge,
  onLineage,
  onRerun,
  showAgentSteps,
  canInlineVisuals,
  text,
  answerSources,
  targetOf,
  scenarioArtifacts,
  diagramArtifacts,
  answerFiles,
  menuSlot,
  setMenuSlot,
}: AnswerBodyProps) {
  const {
    citations,
    outdatedFiles,
    showCitations,
    calculations,
    openRun,
    setOpenRun,
    sourceRef,
    inlineCharts,
  } = answerSources;
  const { nonScenarioArtifacts, inlineImages } = answerFiles;

  return (
    <MessageVerificationScope message={message} citations={citations} outdatedFiles={outdatedFiles}>
      <MenuSlotContext.Provider value={menuSlot}>
        <article
          id={inThread ? undefined : `msg-${message.message_id}`}
          className={cn("ai-turn", inThread && "in-thread", focused && "msg-focus-ring")}
          data-answer
        >
          {message.author && !["agent", "agent:lead"].includes(message.author) && (
            <div className="ai-turn-head lbl">{modeLabel(message.author.replace(/^agent:/, ""))}</div>
          )}
          {message.body?.shared_by_name && (
            <div className="ai-turn-head lbl">
              Shared by {String(message.body.shared_by_name)} from{" "}
              {String(message.body.shared_from || "another room")}
              {message.body.by_agent ? ", through an agent" : ""}
            </div>
          )}
          {showAgentSteps && typeof message.body?.thinking === "string" && message.body.thinking.trim() && (
            <ThinkingLine text={message.body.thinking} />
          )}
          <div className="ai-body">
            <Markdown content={text} refs={sourceRef} />
          </div>
          <HouseFigureNotes figures={calculations.figures} />
          <PageCards pages={message.body?.pages} />
          {canInlineVisuals &&
            inlineCharts.map((c) => (
              <div key={c.id} style={{ marginTop: 10 }}>
                <Suspense
                  fallback={
                    <div className="lbl" style={{ padding: 12 }}>
                      Loading chart…
                    </div>
                  }
                >
                  <InlineChart spec={c.spec} />
                </Suspense>
              </div>
            ))}
          {inlineImages.length > 0 && (
            <div className="inline-img-grid">
              {inlineImages.map((img) => (
                <InlineImageCard
                  key={img.artifact_id}
                  artifactId={img.artifact_id}
                  name={img.title || img.name}
                  onOpen={onOpenArtifact ?? (() => undefined)}
                />
              ))}
            </div>
          )}
          {scenarioArtifacts.map((sc) => (
            <ScenarioChatCard
              key={sc.artifact_id}
              artifact={sc}
              removed={Boolean(sc.removed)}
              onInspectDetails={sc.removed ? undefined : onOpenArtifact}
            />
          ))}
          {diagramArtifacts.map((dg) => (
            <DiagramChatCard key={dg.artifact_id} artifact={dg} onInspectDetails={onOpenArtifact} />
          ))}
          {nonScenarioArtifacts.length > 0 && (
            <ArtifactChips onOpenArtifact={onOpenArtifact} nonScenarioArtifacts={nonScenarioArtifacts} />
          )}
          {Array.isArray(message.body?.correction_warnings) &&
            message.body.correction_warnings.length > 0 && <CorrectionWarning message={message} />}
          <div className="answer-proof-bar">
            <MessageStatusSlots message={message} />
            <CalculationStrip runs={calculations.runs} more={calculations.more} onOpen={setOpenRun} />
            {showCitations && onInspectCitation && (
              <CiteStrip
                index={citations}
                outdated={outdatedFiles}
                onOpen={(g) => onInspectCitation(targetOf(g))}
                onOpenFile={onOpenArtifact}
              />
            )}
          </div>
          {!inThread && onOpenThread && (
            <ThreadSummaryBar message={message} people={people} unread={threadUnread} onOpen={onOpenThread} />
          )}
          <AnswerActionBar
            message={message}
            pinnedMemory={pinnedMemory}
            inThread={inThread}
            onOpenThread={onOpenThread}
            onPin={onPin}
            onUnpin={onUnpin}
            onShare={onShare}
            onDiverge={onDiverge}
            onLineage={onLineage}
            onRerun={onRerun}
            answerFiles={answerFiles}
            setMenuSlot={setMenuSlot}
          />
          <CalculationDialog run={openRun} onClose={() => setOpenRun(null)} onOpenArtifact={onOpenArtifact} />
        </article>
      </MenuSlotContext.Provider>
    </MessageVerificationScope>
  );
}

export function AgentCard({
  message,
  people = [],
  files,
  modelsCatalog,
  pinnedMemory,
  focused,
  threadUnread,
  inThread = false,
  onInspectCitation,
  onOpenArtifact,
  onOpenThread,
  onPin,
  onUnpin,
  onShare,
  onDiverge,
  onLineage,
  onRerun,
}: {
  message: Message;
  people?: Person[];
  files: Artifact[];
  modelsCatalog?: ModelsCatalog;
  pinnedMemory?: RoomMemory;
  focused?: boolean;
  threadUnread?: boolean;
  inThread?: boolean;
  onInspectCitation?: (target: CitationTarget) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onOpenThread?: (message: Message) => void;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare?: (message: Message) => void;
  onDiverge?: (message: Message) => void;
  onLineage?: (message: Message) => void;
  onRerun?: (message: Message) => void;
}) {
  const showAgentSteps = useShowAgentSteps();
  const canInlineVisuals = useFeature("inline_visuals");
  const text = String(message.body?.text ?? "");
  const answerSources = useAnswerSources({ message, files, onInspectCitation, onOpenArtifact, text });
  const { artifacts, targetOf } = answerSources;
  const scenarioArtifacts = useMemo(() => artifacts.filter(isScenarioArtifact), [artifacts]);
  const diagramArtifacts = useMemo(() => artifacts.filter(isDiagramArtifact), [artifacts]);
  const answerFiles = useAnswerFiles({
    message,
    files,
    modelsCatalog,
    text,
    answerSources,
  });

  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null);
  return (
    <AnswerBody
      message={message}
      people={people}
      pinnedMemory={pinnedMemory}
      focused={focused}
      threadUnread={threadUnread}
      inThread={inThread}
      onInspectCitation={onInspectCitation}
      onOpenArtifact={onOpenArtifact}
      onOpenThread={onOpenThread}
      onPin={onPin}
      onUnpin={onUnpin}
      onShare={onShare}
      onDiverge={onDiverge}
      onLineage={onLineage}
      onRerun={onRerun}
      showAgentSteps={showAgentSteps}
      canInlineVisuals={canInlineVisuals}
      text={text}
      answerSources={answerSources}
      targetOf={targetOf}
      scenarioArtifacts={scenarioArtifacts}
      diagramArtifacts={diagramArtifacts}
      answerFiles={answerFiles}
      menuSlot={menuSlot}
      setMenuSlot={setMenuSlot}
    />
  );
}

function AttachmentList({
  attachments,
  files,
  onOpenArtifact,
}: {
  attachments: unknown;
  files: Artifact[];
  onOpenArtifact?: (artifactId: string) => void;
}) {
  const items = (Array.isArray(attachments) ? attachments : []) as {
    artifact_id?: string;
    name?: string;
    title?: string;
    removed?: boolean;
  }[];
  if (!items.length) return null;
  return (
    <div className="msg-attachments">
      {items.map((att, idx) => {
        if (!att.artifact_id) return null;
        const removed = Boolean(att.removed);
        const resolved = files.find((f) => f.artifact_id === att.artifact_id) ?? (att as Artifact);
        if (isScenarioArtifact(resolved)) {
          return (
            <ScenarioChatCard
              key={`${att.artifact_id}-${idx}`}
              artifact={resolved}
              removed={removed}
              onInspectDetails={removed ? undefined : onOpenArtifact}
            />
          );
        }
        if (isDiagramArtifact(resolved))
          return (
            <DiagramChatCard
              key={`${att.artifact_id}-${idx}`}
              artifact={resolved}
              onInspectDetails={onOpenArtifact}
            />
          );
        if (removed) {
          return (
            <span key={`${att.artifact_id}-${idx}`} className="chip opacity-60">
              <FileText size={12} />
              <span>{att.title || att.name || "Attachment"} · Removed</span>
            </span>
          );
        }
        return (
          <button
            key={`${att.artifact_id}-${idx}`}
            type="button"
            className="chip"
            title={att.title || att.name || "Open attachment"}
            onClick={() => onOpenArtifact?.(att.artifact_id!)}
          >
            <FileText size={12} />
            <span>{att.title || att.name || "Open attachment"}</span>
          </button>
        );
      })}
    </div>
  );
}

export function OptimisticMessageRow({
  me,
  displayName,
  text,
  attachments = [],
  createdAt,
  asAgent = false,
  status,
  showStartingIndicator = true,
  error,
  inThread = false,
  onRetry,
  onEdit,
  onDismiss,
}: {
  me: string;
  displayName: string;
  text: string;
  attachments?: string[];
  createdAt: string;
  asAgent?: boolean;
  status: "uploading" | "sending" | "failed";
  showStartingIndicator?: boolean;
  error?: string;
  inThread?: boolean;
  onRetry: () => void;
  onEdit?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className={cn(
        "msg-chat is-me",
        inThread && "in-thread",
        status !== "failed" ? "is-optimistic" : "is-send-failed",
      )}
      data-testid="conclave-optimistic-message"
      data-send-status={status}
    >
      <Avatar pid={me} name={displayName} />
      <div className="msg-chat-body">
        <div className="msg-chat-meta">
          <strong>{displayName}</strong>
          <span className="lbl">
            {status === "uploading" ? "Uploading…" : status === "sending" ? "Sending…" : time(createdAt)}
          </span>
        </div>
        {text && <div className="msg-chat-text">{text}</div>}
        {attachments.length > 0 && (
          <div className="msg-attachments">
            {attachments.map((label, idx) => (
              <span key={`${label}-${idx}`} className="chip">
                <FileText size={12} />
                <span>{label}</span>
              </span>
            ))}
          </div>
        )}
        {status === "failed" && (
          <div className="msg-send-error" role="alert">
            <AlertTriangle size={13} className="shrink-0" />
            <span className="msg-send-error-text">{error || "Could not send message"}</span>
            <button type="button" className="link-btn" onClick={onRetry}>
              Retry
            </button>
            {onEdit && (
              <button type="button" className="link-btn" onClick={onEdit}>
                Edit
              </button>
            )}
            <button type="button" className="link-btn" onClick={onDismiss}>
              Dismiss
            </button>
          </div>
        )}
        {status !== "failed" && asAgent && showStartingIndicator && (
          <div className="trace-foot" style={{ marginTop: 6 }}>
            <ThinkingState
              status="thinking"
              title={status === "uploading" ? "Uploading files" : "Starting"}
              showTimer={false}
              collapsible={false}
              steps={[]}
            />
          </div>
        )}
      </div>
    </div>
  );
}

type EventMessageProps = {
  message: Message;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  artifactId: string | undefined;
};

function EventMessage({ message, onOpenArtifact, artifactId }: EventMessageProps) {
  return (
    <div className="msg-event">
      <span>{String(message.body?.text ?? message.body?.event ?? "Space update")}</span>
      {artifactId && onOpenArtifact && (
        <button
          type="button"
          className="link-btn"
          style={{ marginLeft: 8 }}
          onClick={() => onOpenArtifact(artifactId)}
        >
          Open file
        </button>
      )}
      <span className="lbl" style={{ marginLeft: 8 }}>
        {time(message.created_at)}
      </span>
    </div>
  );
}

type AgentTurnProps = {
  message: Message;
  files: Artifact[];
  taskStatuses: Record<string, string>;
  taskDurations: Record<string, number> | undefined;
  draft: StreamDraft | undefined;
  focused: boolean | undefined;
  inThread: boolean;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onOpenTask: ((taskId: string) => void) | undefined;
  onCancelTask: ((taskId: string) => void) | undefined;
  isMe: boolean;
  displayName: string;
  replyBtn: JSX.Element | null;
  threadBar: JSX.Element | null;
  meta: string;
};

function AgentTurn({
  message,
  files,
  taskStatuses,
  taskDurations,
  draft,
  focused,
  inThread,
  onOpenArtifact,
  onOpenTask,
  onCancelTask,
  isMe,
  displayName,
  replyBtn,
  threadBar,
  meta,
}: AgentTurnProps) {
  return (
    <div
      id={inThread ? undefined : `msg-${message.message_id}`}
      className={cn("task-turn", focused && "msg-focus-ring")}
    >
      <div className={cn("msg-chat", isMe && "is-me")}>
        <Avatar pid={message.author} name={displayName} />
        <div className="msg-chat-body">
          <div className="msg-chat-meta">
            <strong>{displayName}</strong>
            {message.body?.by_agent ? <span className="lbl">written by an agent</span> : null}
            <span className="lbl">{time(message.created_at)}</span>
          </div>
          <div className="msg-chat-text">
            {String(message.body?.prompt || message.body?.text || "Agent task")}
          </div>
          <AttachmentList
            attachments={message.body?.attachments}
            files={files}
            onOpenArtifact={onOpenArtifact}
          />
          {(meta || replyBtn) && (
            <div className="msg-chat-actions">
              {meta && <span className="turn-model-meta">{meta}</span>}
              {replyBtn}
            </div>
          )}
          {threadBar}
        </div>
      </div>
      <TaskRun
        taskId={message.task_id!}
        startedAt={message.created_at}
        knownStatus={taskStatuses[message.task_id!]}
        knownDurationMs={taskDurations?.[message.task_id!]}
        draft={draft}
        files={files}
        inThread={inThread}
        threadRootId={message.thread_root_id}
        onOpenTask={onOpenTask}
        onCancel={onCancelTask}
      />
    </div>
  );
}

type ChatMessageBodyProps = {
  message: Message;
  files: Artifact[];
  pinnedMemory: RoomMemory | undefined;
  inThread: boolean;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onDiverge: ((message: Message) => void) | undefined;
  displayName: string;
  replyBtn: JSX.Element | null;
  threadBar: JSX.Element | null;
  text: string;
  attachedArtifactId: string | undefined;
  attachedName: string | undefined;
  showChatActions: boolean;
};

function ChatMessageBody({
  message,
  files,
  pinnedMemory,
  inThread,
  onOpenArtifact,
  onPin,
  onUnpin,
  onDiverge,
  displayName,
  replyBtn,
  threadBar,
  text,
  attachedArtifactId,
  attachedName,
  showChatActions,
}: ChatMessageBodyProps) {
  return (
    <div className="msg-chat-body">
      <div className="msg-chat-meta">
        <strong>{displayName}</strong>
        <span className="lbl">{time(message.created_at)}</span>
      </div>
      {Boolean(message.body?.error) && (
        <div className="alert-box" style={{ marginBottom: 6 }}>
          <AlertTriangle size={13} style={{ marginRight: 5 }} />
          {String(message.body.error)}
        </div>
      )}
      {text && <div className="msg-chat-text">{text}</div>}
      {attachedArtifactId && onOpenArtifact && (
        <button
          type="button"
          className="chip"
          title={attachedName || "Open attachment"}
          style={{ marginTop: 6 }}
          onClick={() => onOpenArtifact(attachedArtifactId)}
        >
          <FileText size={12} />
          <span>{attachedName || "Open attachment"}</span>
        </button>
      )}
      <AttachmentList attachments={message.body?.attachments} files={files} onOpenArtifact={onOpenArtifact} />
      {threadBar}
      {showChatActions && (
        <div className="msg-chat-actions">
          {replyBtn}
          {onPin && (
            <ActBtn
              icon={<Pin size={13} />}
              label={pinnedMemory ? "Pinned" : "Pin"}
              title={pinnedMemory ? "Pinned for the agents. Click to unpin." : "Pin for the agents"}
              active={Boolean(pinnedMemory)}
              onClick={() => (pinnedMemory && onUnpin ? onUnpin(pinnedMemory.memory_id) : onPin(message))}
            />
          )}
          {!inThread && onDiverge && (
            <ActBtn
              icon={<GitBranch size={13} />}
              label="Branch into a new chat"
              onClick={() => onDiverge(message)}
            />
          )}
        </div>
      )}
    </div>
  );
}

type ChatMessageProps = {
  message: Message;
  files: Artifact[];
  pinnedMemory: RoomMemory | undefined;
  focused: boolean | undefined;
  inThread: boolean;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onDiverge: ((message: Message) => void) | undefined;
  isMe: boolean;
  displayName: string;
  replyBtn: JSX.Element | null;
  threadBar: JSX.Element | null;
  text: string;
  attachedArtifactId: string | undefined;
  attachedName: string | undefined;
  showChatActions: boolean;
};

function ChatMessage({
  message,
  files,
  pinnedMemory,
  focused,
  inThread,
  onOpenArtifact,
  onPin,
  onUnpin,
  onDiverge,
  isMe,
  displayName,
  replyBtn,
  threadBar,
  text,
  attachedArtifactId,
  attachedName,
  showChatActions,
}: ChatMessageProps) {
  return (
    <div
      id={inThread ? undefined : `msg-${message.message_id}`}
      className={cn("msg-chat", isMe && "is-me", inThread && "in-thread", focused && "msg-focus-ring")}
    >
      <Avatar pid={message.author} name={displayName} />
      <ChatMessageBody
        message={message}
        files={files}
        pinnedMemory={pinnedMemory}
        inThread={inThread}
        onOpenArtifact={onOpenArtifact}
        onPin={onPin}
        onUnpin={onUnpin}
        onDiverge={onDiverge}
        displayName={displayName}
        replyBtn={replyBtn}
        threadBar={threadBar}
        text={text}
        attachedArtifactId={attachedArtifactId}
        attachedName={attachedName}
        showChatActions={showChatActions}
      />
    </div>
  );
}

export function MessageRow({
  message,
  me,
  people,
  files,
  approvals = [],
  taskStatuses = {},
  taskDurations,
  draft,
  modelsCatalog,
  pinnedMemory,
  focused,
  threadUnread,
  inThread = false,
  onInspectCitation,
  onOpenArtifact,
  onOpenThread,
  onOpenTask,
  onCancelTask,
  onPin,
  onUnpin,
  onShare,
  onDiverge,
  onLineage,
  onApprovalDecided,
  onQuestionAnswered,
  onRerun,
}: {
  message: Message;
  me: string;
  people: Person[];
  files: Artifact[];
  approvals?: Approval[];
  taskStatuses?: Record<string, string>;
  taskDurations?: Record<string, number>;
  draft?: StreamDraft;
  modelsCatalog?: ModelsCatalog;
  pinnedMemory?: RoomMemory;
  focused?: boolean;
  threadUnread?: boolean;
  inThread?: boolean;
  onInspectCitation?: (target: CitationTarget) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onOpenThread?: (message: Message) => void;
  onOpenTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare?: (message: Message) => void;
  onDiverge?: (message: Message) => void;
  onLineage?: (message: Message) => void;
  onApprovalDecided?: (updated: Approval) => void;
  onQuestionAnswered?: () => void;
  onRerun?: (message: Message) => void;
}) {
  if (message.kind === "event") {
    const artifactId = message.body?.artifact_id as string | undefined;
    return <EventMessage message={message} onOpenArtifact={onOpenArtifact} artifactId={artifactId} />;
  }

  if (message.kind === "approval") {
    return (
      <FeedApproval
        message={message}
        approvals={approvals}
        taskStatus={message.task_id ? taskStatuses[message.task_id] : undefined}
        compact={inThread}
        onDecided={onApprovalDecided}
      />
    );
  }

  if (message.kind === "question") {
    return (
      <QuestionCard
        question={message.body as AgentQuestion}
        compact={inThread}
        onAnswered={onQuestionAnswered}
      />
    );
  }

  if (message.kind === "agent") {
    return (
      <AgentCard
        message={message}
        people={people}
        files={files}
        modelsCatalog={modelsCatalog}
        pinnedMemory={pinnedMemory}
        focused={focused}
        threadUnread={threadUnread}
        inThread={inThread}
        onInspectCitation={onInspectCitation}
        onOpenArtifact={onOpenArtifact}
        onOpenThread={onOpenThread}
        onPin={onPin}
        onUnpin={onUnpin}
        onShare={onShare}
        onDiverge={onDiverge}
        onLineage={onLineage}
        onRerun={onRerun}
      />
    );
  }

  const isMe = message.author === me;
  const displayName = String(message.body?.author_name || nameOf(people, message.author));
  const replyBtn =
    !inThread && onOpenThread ? (
      <ActBtn
        icon={<MessageSquare size={13} />}
        label={`Reply${message.reply_count ? ` (${message.reply_count})` : ""}`}
        onClick={() => onOpenThread(message)}
      />
    ) : null;
  const threadBar =
    !inThread && onOpenThread ? (
      <ThreadSummaryBar message={message} people={people} unread={threadUnread} onOpen={onOpenThread} />
    ) : null;

  if (message.kind === "task" && message.task_id) {
    const rawModel = String(message.body?.model_id || message.body?.model_used || "");
    const rawThink = String(message.body?.thinking_level || "") as ThinkingLevel | "";
    const meta = [
      rawModel ? formatModelShortName(rawModel, modelsCatalog) : "",
      rawThink && rawThink in THINKING_LABELS ? THINKING_LABELS[rawThink] : "",
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <AgentTurn
        message={message}
        files={files}
        taskStatuses={taskStatuses}
        taskDurations={taskDurations}
        draft={draft}
        focused={focused}
        inThread={inThread}
        onOpenArtifact={onOpenArtifact}
        onOpenTask={onOpenTask}
        onCancelTask={onCancelTask}
        isMe={isMe}
        displayName={displayName}
        replyBtn={replyBtn}
        threadBar={threadBar}
        meta={meta}
      />
    );
  }

  const text = String(message.body?.text ?? message.body?.prompt ?? "");
  const attachedArtifactId = message.body?.artifact_id as string | undefined;
  const attachedName = message.body?.file_name as string | undefined;
  const showChatActions = Boolean(replyBtn || onPin || (!inThread && onDiverge));

  return (
    <ChatMessage
      message={message}
      files={files}
      pinnedMemory={pinnedMemory}
      focused={focused}
      inThread={inThread}
      onOpenArtifact={onOpenArtifact}
      onPin={onPin}
      onUnpin={onUnpin}
      onDiverge={onDiverge}
      isMe={isMe}
      displayName={displayName}
      replyBtn={replyBtn}
      threadBar={threadBar}
      text={text}
      attachedArtifactId={attachedArtifactId}
      attachedName={attachedName}
      showChatActions={showChatActions}
    />
  );
}

export const MemoMessageRow = memo(MessageRow);

const VIRTUAL_THRESHOLD = 140;
const ROW_GAP_PX = 20;
const EST_HEIGHT: Record<Message["kind"], number> = {
  event: 42,
  task: 220,
  approval: 136,
  question: 300,
  agent: 190,
  chat: 88,
};

export type MessageFeedHandle = {
  captureAnchor: () => void;
  scrollToMessage: (messageId: string, opts?: { align?: "center" | "top" }) => void;
  scrollToBottom: (force?: boolean) => void;
  getMessageTops: (messageIds: readonly string[]) => Map<string, number>;
};

type MessageFeedListProps = {
  spaceId: string;
  feedRef: RefObject<HTMLDivElement | null>;
  messages: Message[];
  highlightedMessageId?: string | null;
  firstUnreadMessageId?: string | null;
  isThreadUnread?: (message: Message) => boolean;
  me: string;
  people: Person[];
  files: Artifact[];
  approvals: Approval[];
  taskStatuses: Record<string, string>;
  taskDurations?: Record<string, number>;
  drafts: Record<string, StreamDraft>;
  modelsCatalog?: ModelsCatalog;
  pinnedByMessageId: Map<string, RoomMemory>;
  onNearTop?: () => void;
  onNearBottom?: () => void;
  onFollowChange?: (following: boolean) => void;
  onInspectCitation: (target: CitationTarget) => void;
  onOpenArtifact: (artifactId: string) => void;
  onOpenThread: (message: Message) => void;
  onOpenTask: (taskId: string) => void;
  onCancelTask: (taskId: string) => void;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare: (message: Message) => void;
  onDiverge?: (message: Message) => void;
  onLineage: (message: Message) => void;
  onApprovalDecided: (updated: Approval) => void;
  onQuestionAnswered?: () => void;
  onRerun?: (message: Message) => void;
};

type UseFeedVirtualizerOptions = {
  spaceId: string;
  feedRef: RefObject<HTMLDivElement | null>;
  messages: Message[];
  messagesRef: RefObject<Message[]>;
  virtualized: boolean;
  stackRef: RefObject<HTMLDivElement | null>;
  listTopInFeed: () => number;
  scrollMargin: number;
  setScrollMargin: Dispatch<SetStateAction<number>>;
};

function useFeedVirtualizer({
  spaceId,
  feedRef,
  messages,
  messagesRef,
  virtualized,
  stackRef,
  listTopInFeed,
  scrollMargin,
  setScrollMargin,
}: UseFeedVirtualizerOptions) {
  useLayoutEffect(() => {
    if (!virtualized) return;
    const update = () => {
      const next = Math.max(0, Math.round(listTopInFeed()));
      setScrollMargin((prev) => (Math.abs(prev - next) > 1 ? next : prev));
    };
    update();
    const parent = stackRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [virtualized, messages.length, listTopInFeed]);
  const estimateSize = useCallback(
    (i: number) => (EST_HEIGHT[messagesRef.current[i]?.kind ?? "chat"] ?? 88) + ROW_GAP_PX,
    [],
  );
  const getItemKey = useCallback((i: number) => messagesRef.current[i]?.message_id ?? i, []);
  const virtualizer = useVirtualizer({
    enabled: virtualized,
    count: virtualized ? messages.length : 0,
    getScrollElement: () => feedRef.current,
    estimateSize,
    getItemKey,
    overscan: 8,
    scrollMargin,
    initialRect: { width: 800, height: 800 },
  });
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
  const bottomRafRef = useRef<number | null>(null);
  const cancelPendingBottomScroll = useCallback(() => {
    if (bottomRafRef.current !== null) {
      cancelAnimationFrame(bottomRafRef.current);
      bottomRafRef.current = null;
    }
  }, []);
  const heightMapRef = useRef<Map<string, number>>(new Map());
  const anchorRef = useRef<{ id: string; offsetFromTop: number } | null>(null);
  const pendingPrependRef = useRef<{
    id: string;
    offsetFromTop: number;
    prevScrollHeight: number;
    prevScrollTop: number;
    attempts: number;
  } | null>(null);
  const pendingFocusRef = useRef<{ id: string; attempts: number; align: "center" | "top" } | null>(null);
  const atBottomRef = useRef(true);
  const focusRafRef = useRef<number | null>(null);
  useEffect(() => {
    cancelPendingBottomScroll();
    heightMapRef.current.clear();
    anchorRef.current = null;
    pendingPrependRef.current = null;
    if (focusRafRef.current !== null) {
      cancelAnimationFrame(focusRafRef.current);
      focusRafRef.current = null;
    }
    pendingFocusRef.current = null;
    atBottomRef.current = true;
    return () => {
      cancelPendingBottomScroll();
      if (focusRafRef.current !== null) {
        cancelAnimationFrame(focusRafRef.current);
        focusRafRef.current = null;
      }
    };
  }, [spaceId, cancelPendingBottomScroll]);
  const findVisibleAnchor = useCallback((): { id: string; offsetFromTop: number } | null => {
    const feedEl = feedRef.current;
    const stackEl = stackRef.current;
    if (!feedEl || !stackEl) return null;
    const feedRect = feedEl.getBoundingClientRect();
    for (const el of stackEl.querySelectorAll<HTMLElement>("[data-message-id]")) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom > feedRect.top + 1 && el.dataset.messageId) {
        return { id: el.dataset.messageId, offsetFromTop: rect.top - feedRect.top };
      }
    }
    return null;
  }, [feedRef]);
  return {
    virtualizer,
    bottomRafRef,
    cancelPendingBottomScroll,
    heightMapRef,
    anchorRef,
    pendingPrependRef,
    pendingFocusRef,
    atBottomRef,
    focusRafRef,
    findVisibleAnchor,
  };
}

type UseScrollAnchorOptions = {
  feedRef: RefObject<HTMLDivElement | null>;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
};

function useScrollAnchor({ feedRef, feedVirtualizer }: UseScrollAnchorOptions) {
  const { cancelPendingBottomScroll, anchorRef, pendingPrependRef, atBottomRef, findVisibleAnchor } =
    feedVirtualizer;

  const suppressUntilRef = useRef(0);
  const programmaticRef = useRef(false);
  const programmaticTargetRef = useRef(0);
  const progTimerRef = useRef<number | undefined>(undefined);
  const setScrollTopProgrammatic = useCallback(
    (nextTop: number, suppressMs = 200) => {
      const feedEl = feedRef.current;
      if (!feedEl) return;
      const clamped = Math.min(Math.max(0, feedEl.scrollHeight - feedEl.clientHeight), Math.max(0, nextTop));
      programmaticRef.current = true;
      programmaticTargetRef.current = clamped;
      window.clearTimeout(progTimerRef.current);
      suppressUntilRef.current = Math.max(suppressUntilRef.current, performance.now() + suppressMs);
      feedEl.scrollTop = clamped;
      programmaticTargetRef.current = feedEl.scrollTop;
      progTimerRef.current = window.setTimeout(() => {
        programmaticRef.current = false;
      }, 16);
    },
    [feedRef],
  );
  const captureAnchor = useCallback(() => {
    cancelPendingBottomScroll();
    const feedEl = feedRef.current;
    if (!feedEl) return;
    const anchor = findVisibleAnchor();
    if (anchor) anchorRef.current = anchor;
    pendingPrependRef.current = {
      id: anchor?.id ?? "",
      offsetFromTop: anchor?.offsetFromTop ?? 0,
      prevScrollHeight: feedEl.scrollHeight,
      prevScrollTop: feedEl.scrollTop,
      attempts: 0,
    };
    atBottomRef.current = false;
  }, [feedRef, findVisibleAnchor, cancelPendingBottomScroll]);
  return {
    suppressUntilRef,
    programmaticRef,
    programmaticTargetRef,
    progTimerRef,
    setScrollTopProgrammatic,
    captureAnchor,
  };
}

type UseMessageSlotsOptions = {
  feedRef: RefObject<HTMLDivElement | null>;
  ref: ForwardedRef<MessageFeedHandle>;
  callbacksRef: RefObject<{
    onNearTop: (() => void) | undefined;
    onNearBottom: (() => void) | undefined;
    onFollowChange: ((following: boolean) => void) | undefined;
  }>;
  messagesRef: RefObject<Message[]>;
  virtualized: boolean;
  listTopInFeed: () => number;
  scrollMargin: number;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
  setScrollTopProgrammatic: (nextTop: number, suppressMs?: number) => void;
  captureAnchor: () => void;
};

function useMessageSlots({
  feedRef,
  ref,
  callbacksRef,
  messagesRef,
  virtualized,
  listTopInFeed,
  scrollMargin,
  feedVirtualizer,
  setScrollTopProgrammatic,
  captureAnchor,
}: UseMessageSlotsOptions) {
  const { virtualizer, bottomRafRef, cancelPendingBottomScroll, pendingFocusRef, atBottomRef } =
    feedVirtualizer;

  const [layoutTick, setLayoutTick] = useState(0);
  const scrollToMessage = useCallback(
    (messageId: string, opts?: { align?: "center" | "top" }) => {
      cancelPendingBottomScroll();
      atBottomRef.current = false;
      pendingFocusRef.current = { id: messageId, attempts: 0, align: opts?.align ?? "center" };
      setLayoutTick((t) => t + 1);
    },
    [cancelPendingBottomScroll],
  );
  const scrollToBottom = useCallback(
    (force = false) => {
      const feedEl = feedRef.current;
      if (!feedEl) return;
      const dist = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
      if (force || atBottomRef.current || dist < 160) {
        cancelPendingBottomScroll();
        atBottomRef.current = true;
        callbacksRef.current.onFollowChange?.(true);
        pendingFocusRef.current = null;
        bottomRafRef.current = requestAnimationFrame(() => {
          bottomRafRef.current = null;
          if (atBottomRef.current && feedRef.current)
            setScrollTopProgrammatic(feedRef.current.scrollHeight, 120);
        });
      }
    },
    [feedRef, setScrollTopProgrammatic, cancelPendingBottomScroll],
  );
  const nodeMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const getMessageTops = useCallback(
    (messageIds: readonly string[]): Map<string, number> => {
      const out = new Map<string, number>();
      const feedEl = feedRef.current;
      if (!feedEl || !messageIds.length) return out;
      const feedRect = feedEl.getBoundingClientRect();
      for (const id of messageIds) {
        const node = nodeMapRef.current.get(id);
        if (node?.isConnected) out.set(id, node.getBoundingClientRect().top - feedRect.top);
      }
      if (virtualized && out.size < messageIds.length) {
        const want = new Set(messageIds);
        const cache = virtualizer.measurementsCache;
        const base = listTopInFeed() - feedEl.scrollTop - scrollMargin;
        const msgs = messagesRef.current;
        for (let i = 0; i < msgs.length; i++) {
          const id = msgs[i]!.message_id;
          if (want.has(id) && !out.has(id) && cache[i]) out.set(id, base + cache[i]!.start);
        }
      }
      return out;
    },
    [feedRef, listTopInFeed, virtualized, virtualizer, scrollMargin],
  );
  useImperativeHandle(ref, () => ({ captureAnchor, scrollToMessage, scrollToBottom, getMessageTops }), [
    captureAnchor,
    scrollToMessage,
    scrollToBottom,
    getMessageTops,
  ]);
  const slotObserverRef = useRef<ResizeObserver | null>(null);
  const registerSlot = useCallback(
    (messageId: string) => (el: HTMLDivElement | null) => {
      const prev = nodeMapRef.current.get(messageId);
      if (prev && prev !== el) slotObserverRef.current?.unobserve(prev);
      if (el) {
        nodeMapRef.current.set(messageId, el);
        slotObserverRef.current?.observe(el);
      } else {
        nodeMapRef.current.delete(messageId);
      }
      if (virtualized) virtualizer.measureElement(el);
    },
    [virtualized, virtualizer],
  );
  return { layoutTick, setLayoutTick, nodeMapRef, slotObserverRef, registerSlot };
}

type UseFeedResizeAnchorOptions = {
  feedRef: RefObject<HTMLDivElement | null>;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
  setScrollTopProgrammatic: (nextTop: number, suppressMs?: number) => void;
  nodeMapRef: RefObject<Map<string, HTMLDivElement>>;
  slotObserverRef: RefObject<ResizeObserver | null>;
};

function useFeedResizeAnchor({
  feedRef,
  feedVirtualizer,
  setScrollTopProgrammatic,
  nodeMapRef,
  slotObserverRef,
}: UseFeedResizeAnchorOptions) {
  const { heightMapRef, anchorRef, pendingPrependRef, pendingFocusRef, atBottomRef } = feedVirtualizer;

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const feedEl = feedRef.current;
      let changed = false;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const mid = el.dataset.messageId;
        if (!mid) continue;
        const nextH = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height);
        if (nextH > 0 && heightMapRef.current.get(mid) !== nextH) {
          heightMapRef.current.set(mid, nextH);
          changed = true;
        }
      }
      if (!changed || !feedEl || pendingPrependRef.current || pendingFocusRef.current) return;
      if (atBottomRef.current) {
        setScrollTopProgrammatic(feedEl.scrollHeight - feedEl.clientHeight, 100);
      } else if (anchorRef.current) {
        const anchorEl = nodeMapRef.current.get(anchorRef.current.id);
        if (anchorEl?.isConnected) {
          const drift =
            anchorEl.getBoundingClientRect().top -
            feedEl.getBoundingClientRect().top -
            anchorRef.current.offsetFromTop;
          if (Math.abs(drift) > 0.5) setScrollTopProgrammatic(feedEl.scrollTop + drift, 150);
        }
      }
    });
    slotObserverRef.current = ro;
    for (const node of nodeMapRef.current.values()) ro.observe(node);
    return () => {
      ro.disconnect();
      slotObserverRef.current = null;
    };
  }, [feedRef, setScrollTopProgrammatic]);
}

type UseFeedScrollTrackingOptions = {
  feedRef: RefObject<HTMLDivElement | null>;
  callbacksRef: RefObject<{
    onNearTop: (() => void) | undefined;
    onNearBottom: (() => void) | undefined;
    onFollowChange: ((following: boolean) => void) | undefined;
  }>;
  stackRef: RefObject<HTMLDivElement | null>;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
  scrollAnchor: ReturnType<typeof useScrollAnchor>;
  setScrollTopProgrammatic: (nextTop: number, suppressMs?: number) => void;
};

function useFeedScrollTracking({
  feedRef,
  callbacksRef,
  stackRef,
  feedVirtualizer,
  scrollAnchor,
  setScrollTopProgrammatic,
}: UseFeedScrollTrackingOptions) {
  const {
    cancelPendingBottomScroll,
    anchorRef,
    pendingPrependRef,
    pendingFocusRef,
    atBottomRef,
    findVisibleAnchor,
  } = feedVirtualizer;
  const { suppressUntilRef, programmaticRef, programmaticTargetRef } = scrollAnchor;

  const lastTopRef = useRef(0);
  useEffect(() => {
    const feedEl = feedRef.current;
    if (!feedEl) return;
    const handleScroll = () => {
      const distFromBottom = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
      const isOurScroll =
        programmaticRef.current && Math.abs(feedEl.scrollTop - programmaticTargetRef.current) <= 4;
      if (!isOurScroll) {
        programmaticRef.current = false;
        pendingPrependRef.current = null;
        cancelPendingBottomScroll();
        atBottomRef.current =
          feedEl.scrollTop < lastTopRef.current
            ? distFromBottom < 4
            : atBottomRef.current || distFromBottom < 80;
        const visible = findVisibleAnchor();
        if (visible) anchorRef.current = visible;
        callbacksRef.current.onFollowChange?.(atBottomRef.current);
      }
      lastTopRef.current = feedEl.scrollTop;
      if (performance.now() >= suppressUntilRef.current && !programmaticRef.current) {
        if (feedEl.scrollTop < 240) callbacksRef.current.onNearTop?.();
        if (distFromBottom < 240) callbacksRef.current.onNearBottom?.();
      }
    };
    feedEl.addEventListener("scroll", handleScroll, { passive: true });
    return () => feedEl.removeEventListener("scroll", handleScroll);
  }, [feedRef, findVisibleAnchor, cancelPendingBottomScroll]);
  useEffect(() => {
    const feedEl = feedRef.current;
    const inner = stackRef.current?.parentElement;
    if (!feedEl || !inner || typeof ResizeObserver === "undefined") return;
    const follow = new ResizeObserver(() => {
      if (atBottomRef.current && !pendingPrependRef.current && !pendingFocusRef.current) {
        setScrollTopProgrammatic(feedEl.scrollHeight, 100);
      }
    });
    follow.observe(inner);
    follow.observe(feedEl);
    const onClick = (e: MouseEvent) => {
      if (!(e.target as Element).closest?.("[aria-expanded]")) return;
      cancelPendingBottomScroll();
      atBottomRef.current = false;
      anchorRef.current = findVisibleAnchor();
      window.setTimeout(() => {
        atBottomRef.current = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 80;
        callbacksRef.current.onFollowChange?.(atBottomRef.current);
      }, 60);
    };
    feedEl.addEventListener("click", onClick, true);
    return () => {
      follow.disconnect();
      feedEl.removeEventListener("click", onClick, true);
    };
  }, [feedRef, setScrollTopProgrammatic, findVisibleAnchor, cancelPendingBottomScroll]);
}

type UseFeedLayoutOptions = {
  spaceId: string;
  feedRef: RefObject<HTMLDivElement | null>;
  messages: Message[];
  ref: ForwardedRef<MessageFeedHandle>;
  callbacksRef: RefObject<{
    onNearTop: (() => void) | undefined;
    onNearBottom: (() => void) | undefined;
    onFollowChange: ((following: boolean) => void) | undefined;
  }>;
};

function useFeedLayout({ spaceId, feedRef, messages, ref, callbacksRef }: UseFeedLayoutOptions) {
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const virtualized = messages.length > VIRTUAL_THRESHOLD;
  const stackRef = useRef<HTMLDivElement>(null);
  const listTopInFeed = useCallback(() => {
    const feedEl = feedRef.current;
    const stackEl = stackRef.current;
    if (!feedEl || !stackEl) return 0;
    return stackEl.getBoundingClientRect().top - feedEl.getBoundingClientRect().top + feedEl.scrollTop;
  }, [feedRef]);
  const [scrollMargin, setScrollMargin] = useState(0);
  const feedVirtualizer = useFeedVirtualizer({
    spaceId,
    feedRef,
    messages,
    messagesRef,
    virtualized,
    stackRef,
    listTopInFeed,
    scrollMargin,
    setScrollMargin,
  });
  const { virtualizer, anchorRef, pendingPrependRef, pendingFocusRef, focusRafRef } = feedVirtualizer;
  const scrollAnchor = useScrollAnchor({
    feedRef,
    feedVirtualizer,
  });
  const {
    suppressUntilRef,
    programmaticRef,
    programmaticTargetRef,
    progTimerRef,
    setScrollTopProgrammatic,
    captureAnchor,
  } = scrollAnchor;
  const { layoutTick, setLayoutTick, nodeMapRef, slotObserverRef, registerSlot } = useMessageSlots({
    feedRef,
    ref,
    callbacksRef,
    messagesRef,
    virtualized,
    listTopInFeed,
    scrollMargin,
    feedVirtualizer,
    setScrollTopProgrammatic,
    captureAnchor,
  });
  useFeedResizeAnchor({
    feedRef,
    feedVirtualizer,
    setScrollTopProgrammatic,
    nodeMapRef,
    slotObserverRef,
  });
  useFeedScrollTracking({
    feedRef,
    callbacksRef,
    stackRef,
    feedVirtualizer,
    scrollAnchor,
    setScrollTopProgrammatic,
  });
  useLayoutEffect(() => {
    const feedEl = feedRef.current;
    if (!feedEl) return;

    const prep = pendingPrependRef.current;
    if (prep) {
      const anchorEl = prep.id ? nodeMapRef.current.get(prep.id) : null;
      if (anchorEl?.isConnected) {
        const drift =
          anchorEl.getBoundingClientRect().top - feedEl.getBoundingClientRect().top - prep.offsetFromTop;
        if (Math.abs(drift) > 0.5) setScrollTopProgrammatic(feedEl.scrollTop + drift, 260);
        anchorRef.current = { id: prep.id, offsetFromTop: prep.offsetFromTop };
        pendingPrependRef.current = null;
      } else if (prep.attempts < 2) {
        setScrollTopProgrammatic(
          Math.max(0, prep.prevScrollTop + (feedEl.scrollHeight - prep.prevScrollHeight)),
          260,
        );
        prep.attempts += 1;
        if (virtualized) setLayoutTick((t) => t + 1);
        else pendingPrependRef.current = null;
      } else {
        pendingPrependRef.current = null;
      }
      return;
    }

    const focus = pendingFocusRef.current;
    if (focus) {
      const targetEl = nodeMapRef.current.get(focus.id);
      if (targetEl?.isConnected) {
        const feedRect = feedEl.getBoundingClientRect();
        const elRect = targetEl.getBoundingClientRect();
        const elTopInFeed = elRect.top - feedRect.top + feedEl.scrollTop;
        const desiredTop =
          focus.align === "top"
            ? Math.max(0, elTopInFeed - 28)
            : Math.max(0, elTopInFeed - Math.max(40, (feedEl.clientHeight - elRect.height) / 2));
        setScrollTopProgrammatic(desiredTop, 350);
        anchorRef.current = {
          id: focus.id,
          offsetFromTop: targetEl.getBoundingClientRect().top - feedRect.top,
        };
        pendingFocusRef.current = null;
      } else if (focus.attempts < 4 && virtualized) {
        const idx = messages.findIndex((m) => m.message_id === focus.id);
        if (idx >= 0) {
          programmaticRef.current = true;
          suppressUntilRef.current = Math.max(suppressUntilRef.current, performance.now() + 350);
          virtualizer.scrollToIndex(idx, { align: focus.align === "top" ? "start" : "center" });
          programmaticTargetRef.current = feedEl.scrollTop;
          window.clearTimeout(progTimerRef.current);
          progTimerRef.current = window.setTimeout(() => {
            programmaticRef.current = false;
          }, 16);
          focus.attempts += 1;
          if (focusRafRef.current !== null) cancelAnimationFrame(focusRafRef.current);
          focusRafRef.current = requestAnimationFrame(() => {
            focusRafRef.current = null;
            setLayoutTick((t) => t + 1);
          });
        } else {
          pendingFocusRef.current = null;
        }
      } else {
        pendingFocusRef.current = null;
      }
    }
  }, [
    messages,
    layoutTick,
    virtualized,
    virtualizer,
    scrollMargin,
    feedRef,
    listTopInFeed,
    setScrollTopProgrammatic,
  ]);
  const virtualItems = virtualized ? virtualizer.getVirtualItems() : [];
  const topSpacer =
    virtualized && virtualItems.length > 0 ? Math.max(0, virtualItems[0]!.start - scrollMargin) : 0;
  const bottomSpacer =
    virtualized && virtualItems.length > 0
      ? Math.max(0, virtualizer.getTotalSize() - (virtualItems[virtualItems.length - 1]!.end - scrollMargin))
      : 0;
  const renderIndices = virtualized ? virtualItems.map((vi) => vi.index) : messages.map((_, i) => i);
  return { virtualized, stackRef, registerSlot, topSpacer, bottomSpacer, renderIndices };
}

export const MessageFeedList = forwardRef<MessageFeedHandle, MessageFeedListProps>(function MessageFeedList(
  {
    spaceId,
    feedRef,
    messages,
    highlightedMessageId,
    firstUnreadMessageId,
    isThreadUnread,
    me,
    people,
    files,
    approvals,
    taskStatuses,
    taskDurations,
    drafts,
    modelsCatalog,
    pinnedByMessageId,
    onNearTop,
    onNearBottom,
    onFollowChange,
    onInspectCitation,
    onOpenArtifact,
    onOpenThread,
    onOpenTask,
    onCancelTask,
    onPin,
    onUnpin,
    onShare,
    onDiverge,
    onLineage,
    onApprovalDecided,
    onQuestionAnswered,
    onRerun,
  },
  ref,
) {
  const showAgentSteps = useShowAgentSteps();
  const callbacksRef = useRef({ onNearTop, onNearBottom, onFollowChange });
  callbacksRef.current = { onNearTop, onNearBottom, onFollowChange };
  const { virtualized, stackRef, registerSlot, topSpacer, bottomSpacer, renderIndices } = useFeedLayout({
    spaceId,
    feedRef,
    messages,
    ref,
    callbacksRef,
  });
  return (
    <div
      ref={stackRef}
      className="feed-list-stack"
      data-virtualized={virtualized ? "true" : "false"}
      data-total-messages={messages.length}
      data-rendered-messages={renderIndices.length}
      style={{ display: "flex", flexDirection: "column", width: "100%", minWidth: 0 }}
    >
      {topSpacer > 0 && (
        <div style={{ height: topSpacer, flexShrink: 0 }} aria-hidden="true" data-testid="feed-top-spacer" />
      )}

      {renderIndices.map((absIdx) => {
        const m = messages[absIdx]!;
        const isHighlighted = highlightedMessageId === m.message_id;
        const nextMsg = messages[absIdx + 1];
        const isFollowedByOwnAnswer =
          m.kind === "task" &&
          Boolean(m.task_id) &&
          nextMsg?.kind === "agent" &&
          nextMsg.task_id === m.task_id;
        const isLastWithLiveStream =
          absIdx === messages.length - 1 &&
          m.kind === "task" &&
          Boolean(m.task_id && (drafts[m.task_id]?.text || drafts[m.task_id]?.steers.length));
        const slotPaddingBottom = isLastWithLiveStream
          ? 0
          : isFollowedByOwnAnswer && showAgentSteps
            ? 6
            : ROW_GAP_PX;
        return (
          <div
            key={m.message_id}
            ref={registerSlot(m.message_id)}
            data-index={absIdx}
            data-message-id={m.message_id}
            data-highlighted={isHighlighted ? "true" : undefined}
            data-task-streaming={isLastWithLiveStream ? "true" : undefined}
            style={{ paddingBottom: slotPaddingBottom, minWidth: 0 }}
          >
            <div className={cn("feed-msg-wrap", isHighlighted && "is-search-focus")}>
              {firstUnreadMessageId === m.message_id && (
                <div
                  className="new-messages-divider"
                  role="separator"
                  aria-label="New messages"
                  data-testid="new-messages-divider"
                >
                  <span>New messages</span>
                </div>
              )}
              <MemoMessageRow
                message={m}
                me={me}
                people={people}
                files={files}
                approvals={approvals}
                taskStatuses={taskStatuses}
                taskDurations={taskDurations}
                draft={m.kind === "task" && m.task_id ? drafts[m.task_id] : undefined}
                modelsCatalog={modelsCatalog}
                pinnedMemory={pinnedByMessageId.get(m.message_id)}
                focused={isHighlighted}
                threadUnread={isThreadUnread?.(m)}
                onInspectCitation={onInspectCitation}
                onOpenArtifact={onOpenArtifact}
                onOpenThread={onOpenThread}
                onOpenTask={onOpenTask}
                onCancelTask={onCancelTask}
                onPin={onPin}
                onUnpin={onUnpin}
                onShare={onShare}
                onDiverge={onDiverge}
                onLineage={onLineage}
                onApprovalDecided={onApprovalDecided}
                onQuestionAnswered={onQuestionAnswered}
                onRerun={onRerun}
              />
            </div>
          </div>
        );
      })}

      {bottomSpacer > 0 && (
        <div
          style={{ height: bottomSpacer, flexShrink: 0 }}
          aria-hidden="true"
          data-testid="feed-bottom-spacer"
        />
      )}
    </div>
  );
});
