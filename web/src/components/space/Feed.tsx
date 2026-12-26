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
  Square,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { toast } from "sonner";

import { CodeBlock as AffectCodeBlock } from "@/components/affectui/code-block";
import { Spinner } from "@/components/affectui/spinner";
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
  type RunState,
  type SourceCitation,
  type StreamActivity,
  type StreamDraft,
  type TaskStep,
  type ThinkingLevel,
} from "@/lib/api";
import { parseChartSpec } from "@/lib/chart-spec";
import { indexCitations } from "@/lib/citations";
import { elapsedWords, groupSteps, isStepRunning, mergeSteps, phaseWords, type RunStep } from "@/lib/run-steps";
import {
  cn,
  dateTime,
  formatApprovalAction,
  formatBytes,
  type GroupedCitation,
  nameOf,
  time,
} from "@/lib/utils";
import { useSpace } from "@/lib/space-context";
import { Menu, MenuItem, MenuSlotContext } from "../ui/Menu";
import { MessageActionSlots, MessageStatusSlots } from "../slots/message-slots";
import { ScenarioChatCard } from "../scenarios/ScenarioCard";
import { isScenarioArtifact } from "@/lib/scenarios";
import { DiagramChatCard } from "../diagrams/DiagramCard";
import { isDiagramArtifact } from "@/lib/diagrams";
import { MessageVerificationScope } from "../verification/ClaimHighlightContext";
import {
  computeOutdatedSources,
  useProofActions,
  type OutdatedSourceNotice,
} from "../verification/ProofContext";
import { SendCheckPanel } from "../verification/SendCheckPanel";
import { ResetPythonButton } from "./ResetPythonButton";
import { Avatar, Badge, Button } from "../ui/primitives";
import type { CitationTarget } from "../viewers/CitationDrawer";
import { InlineChart } from "../viewers/InlineChart";
import { Markdown, type SourceRef } from "../viewers/Markdown";
import { CiteStrip } from "./CiteStrip";
import { RunTrace, ThinkingLine } from "./RunTrace";

/* ---------- Inline Image Card ---------- */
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
        objectUrl = URL.createObjectURL(
          new Blob([bytes], { type: contentType || "image/png" }),
        );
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

/* ---------- Live answer ---------- */
export function LiveStreamCard({
  draft,
  startedAt,
  showSteps = true,
  onOpenTask,
  onCancel,
}: {
  draft: StreamDraft;
  startedAt?: string;
  /** Off when the prompt above already shows this run's steps. */
  showSteps?: boolean;
  onOpenTask?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
}) {
  const steps = useMemo(() => draft.activities.map(fromActivity), [draft.activities]);
  const hasVisibleRunningStep = useMemo(
    () => groupSteps(steps).some((g) => g.steps.length === 1 && isStepRunning(g.steps[0]!)),
    [steps],
  );
  const livePhase = useMemo(() => {
    const running = [...steps].reverse().find(isStepRunning);
    return running && !hasVisibleRunningStep ? running.label || running.tool : undefined;
  }, [steps, hasVisibleRunningStep]);

  if (!showSteps && !draft.text && draft.steers.length === 0) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className={cn("ai-turn", showSteps && "stream-live-shell")}
      data-testid="conclave-stream-card"
    >
      {showSteps && draft.thinking && <ThinkingLine text={draft.thinking} live={draft.phase === "thinking"} />}
      {showSteps && <RunTrace steps={steps} />}

      {draft.text && (
        <div className="ai-body">
          <Markdown content={draft.text} streaming />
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

      {showSteps && (
        <WorkingLine
          startedAt={startedAt}
          stepLabel={livePhase}
          draft={draft}
          showSpinner={!hasVisibleRunningStep}
          onDetails={onOpenTask ? () => onOpenTask(draft.task_id) : undefined}
          onCancel={onCancel ? () => onCancel(draft.task_id) : undefined}
        />
      )}
    </motion.div>
  );
}

function WorkingLine({
  startedAt,
  stepLabel,
  draft,
  showSpinner = true,
  onDetails,
  onCancel,
}: {
  /** When the run began, so the count is right whenever the page was opened. */
  startedAt?: string;
  /** The step under way, when it isn't shown above. */
  stepLabel?: string;
  draft?: StreamDraft;
  showSpinner?: boolean;
  onDetails?: () => void;
  onCancel?: () => void;
}) {
  const [opened] = useState(() => Date.now());
  const [now, setNow] = useState(opened);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const secondsSince = (at: number) => Math.max(0, Math.floor((now - at) / 1000));
  const elapsedSec = secondsSince((startedAt && Date.parse(startedAt)) || opened);
  // A spinner of its own means that no step above says what is going on.
  const phaseLabel = stepLabel ?? (showSpinner ? phaseWords(draft, secondsSince(draft?.updatedAt ?? now)) : undefined);

  return (
    <div className="trace-foot" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      {(showSpinner || phaseLabel) && (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          {showSpinner && <Spinner size={12} className="shrink-0 opacity-70" />}
          {phaseLabel && <span>{phaseLabel}</span>}
        </span>
      )}
      {elapsedSec > 2 && (
        <span className="lbl font-mono text-[11.5px] tabular-nums">{elapsedWords(elapsedSec)}</span>
      )}
      {onDetails && (
        <button type="button" className="link-btn" onClick={onDetails}>
          Run details
        </button>
      )}
      {onCancel && (
        <button
          type="button"
          className="link-btn inline-flex items-center gap-1"
          onClick={onCancel}
        >
          <Square size={10} />
          Stop
        </button>
      )}
    </div>
  );
}

function fromActivity(a: StreamActivity): RunStep {
  return {
    id: a.step_id,
    tool: a.tool,
    label: a.label,
    role: a.role,
    status: a.status,
    args: a.args_preview,
    detail: a.detail,
    error: a.error,
  };
}

function fromTaskStep(s: TaskStep): RunStep {
  return {
    id: s.stepId,
    tool: s.tool,
    label: s.label,
    role: s.role,
    status: s.status,
    args: s.argsPreview,
    detail: s.detail,
    error: s.error,
  };
}

const TERMINAL = ["done", "completed", "failed", "cancelled", "canceled"];

/* ---------- What the agent did for a prompt ---------- */
export function TaskRun({
  taskId,
  startedAt,
  knownStatus,
  draft,
  inThread = false,
  threadRootId,
  onOpenTask,
  onCancel,
}: {
  taskId: string;
  startedAt?: string;
  knownStatus?: string;
  draft?: StreamDraft;
  inThread?: boolean;
  threadRootId?: string | null;
  onOpenTask?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
}) {
  const { spaceId } = useSpace();
  const [run, setRun] = useState<RunState | null>(null);
  // The live draft goes away when the answer lands. Keep the last one so nothing on screen disappears with it.
  const [lastDraft, setLastDraft] = useState(draft);
  if (draft && draft !== lastDraft) setLastDraft(draft);

  const isKnownFinished = Boolean(knownStatus && TERMINAL.includes(knownStatus));

  useEffect(() => {
    let alive = true;
    let poll: number | undefined;

    const load = async () => {
      try {
        const state = await api.run(taskId);
        if (!alive) return;
        setRun(state);
        if (!TERMINAL.includes(state.status)) poll = window.setTimeout(() => void load(), 2000);
      } catch {
        if (alive) poll = window.setTimeout(() => void load(), 4000); // one failed look must not end the updates
      }
    };

    if (isKnownFinished && !inThread) {
      poll = window.setTimeout(() => void load(), 180);
    } else {
      void load();
    }

    return () => {
      alive = false;
      window.clearTimeout(poll);
    };
  }, [taskId, isKnownFinished, inThread]);

  const status = run && TERMINAL.includes(run.status) ? run.status : (knownStatus ?? run?.status ?? "running");
  const isActive = !TERMINAL.includes(status);
  const steps = useMemo(
    () => mergeSteps((run?.workflow?.steps ?? []).map(fromTaskStep), (lastDraft?.activities ?? []).map(fromActivity)),
    [run, lastDraft],
  );
  const stopped = status === "failed" ? "Run failed" : status.startsWith("cancel") ? "Run stopped" : null;

  const hasVisibleRunningStep = useMemo(
    () => groupSteps(steps).some((g) => g.steps.length === 1 && isStepRunning(g.steps[0]!)),
    [steps],
  );
  const activeStepLabel = useMemo(() => {
    const running = [...steps].reverse().find(isStepRunning);
    return running && !hasVisibleRunningStep ? running.label || running.tool : undefined;
  }, [steps, hasVisibleRunningStep]);

  return (
    <div className={cn("ai-turn task-run", isActive && "stream-live-shell")}>
      {lastDraft?.thinking && <ThinkingLine text={lastDraft.thinking} live={isActive && lastDraft.phase === "thinking"} />}
      <RunTrace steps={steps} />
      {isActive ? (
        <WorkingLine
          startedAt={startedAt}
          stepLabel={activeStepLabel}
          draft={lastDraft}
          showSpinner={!hasVisibleRunningStep}
          onDetails={onOpenTask ? () => onOpenTask(taskId) : undefined}
          onCancel={onCancel ? () => onCancel(taskId) : undefined}
        />
      ) : (
        (stopped || steps.length > 0) && (
          <div className="trace-foot" style={{ flexWrap: "wrap", gap: 10 }}>
            {stopped && <span className="trace-failed">{stopped}</span>}
            {onOpenTask && (
              <button type="button" className="link-btn" onClick={() => onOpenTask(taskId)}>
                Run details
              </button>
            )}
            {steps.some((s) => s.tool.startsWith("sandbox.")) && (
              <ResetPythonButton spaceId={spaceId} threadRootId={threadRootId} compact />
            )}
          </div>
        )
      )}
    </div>
  );
}

/** What became of an approval, for someone whose own answer came too late. */
function settledWords(a: Approval): string {
  const by = [...(a.stages ?? [])].reverse().find((s) => s.decided_by)?.decided_by;
  if (a.status === "expired") return "This request has expired.";
  if (a.status === "cancelled") return "This request is no longer needed.";
  return `This was already ${a.status}${by ? ` by ${by}` : ""}.`;
}

/* ---------- Approval Card (multi-stage + preview modal) ---------- */
export function ApprovalCard({
  approval,
  compact = false,
  canDecide = true,
  paused = false,
  onDecided,
}: {
  /** An empty status means it isn't known: the card then shows neither a status nor buttons. */
  approval: Approval;
  compact?: boolean;
  /** Off when this person can't decide it now. */
  canDecide?: boolean;
  /** On for a moment after the list around the card moved, so a click meant for another card does nothing. */
  paused?: boolean;
  onDecided?: (updated: Approval) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [localStatus, setLocalStatus] = useState(approval.status);
  const [reason, setReason] = useState("");
  const [sendCheckBlocked, setSendCheckBlocked] = useState(false);
  const [localReason, setLocalReason] = useState<string | null | undefined>(
    approval.decision_reason,
  );

  useEffect(() => {
    setLocalStatus(approval.status);
    setLocalReason(approval.decision_reason);
  }, [approval.status, approval.decision_reason]);

  const title = formatApprovalAction(approval.summary?.action, approval.tool);
  const detailText =
    approval.summary?.preview ||
    approval.summary?.reason ||
    approval.summary?.subject ||
    "";
  const isPending = localStatus === "pending";
  const showDecision = isPending && canDecide;
  const stages = approval.stages ?? [];

  const decide = async (allow: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await api.decide(approval.approval_id, allow, reason);
      // Core answers with the approval as it stands, also when someone else settled it first.
      const recorded = allow
        ? updated.status === "approved" ||
          (updated.status === "pending" && (updated.current_stage ?? 0) > (approval.current_stage ?? 0))
        : updated.status === "declined" || updated.status === "denied";
      setLocalStatus(updated.status);
      setLocalReason(updated.decision_reason ?? (recorded ? reason.trim() || null : null));
      setReason("");
      if (recorded) toast.success(allow ? "Approval recorded" : "Action declined");
      else toast.error(`${updated.status === "pending" ? "This is still waiting." : settledWords(updated)} Your decision was not recorded.`);
      onDecided?.(updated);
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision");
      if (err instanceof ApiError && err.status === 409) {
        // Decided, expired or stopped meanwhile: show what it is now.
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

  const isApproved = localStatus === "approved";
  const isRejected =
    localStatus === "denied" || localStatus === "declined" || localStatus === "expired";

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
            <Badge
              live={isPending}
              variant={
                isApproved ? "success" : isRejected ? "destructive" : "warning"
              }
            >
              {localStatus}
            </Badge>
          )}
          {approval.expires_at && isPending && (
            <Badge variant="outline">
              <Clock size={10} /> Expires {dateTime(approval.expires_at)}
            </Badge>
          )}
          {approval.space_name && (
            <span className="lbl">in {approval.space_name}</span>
          )}
        </div>
        <button
          type="button"
          className="link-btn"
          onClick={() => setPreviewOpen(true)}
        >
          Details
        </button>
      </div>

      {detailText && (
        <div style={{ fontSize: 13, marginTop: 6, color: "var(--soft)" }}>
          {String(detailText)}
        </div>
      )}

      <SendCheckPanel
        kind="approval"
        subjectId={approval.approval_id}
        spaceId={approval.space_id}
        tool={approval.tool}
        isPending={isPending}
        onBlockingChange={(blocked) => setSendCheckBlocked(blocked)}
      />

      {localReason && localStatus && !isPending && (
        <div className="lbl" style={{ marginTop: 6 }}>
          Decision rationale: <em>{localReason}</em>
        </div>
      )}

      {stages.length > 1 && (
        <div className="approval-stage-rail">
          {stages.map((st, idx) => {
            const stageOk = st.status === "approved";
            const stageBad = st.status === "denied" || st.status === "declined";
            const stageCurrent = !stageOk && !stageBad && idx === (approval.current_stage ?? 0);
            return (
              <Badge
                key={idx}
                live={stageCurrent && isPending}
                variant={
                  stageOk
                    ? "success"
                    : stageBad
                      ? "destructive"
                      : stageCurrent
                        ? "warning"
                        : "outline"
                }
              >
                {stageOk ? <CheckCircle2 size={10} /> : null}
                Stage {idx + 1}: {st.role}
                {st.division_id ? ` (${st.division_id})` : ""}
                {st.status ? ` · ${st.status}` : ""}
                {st.reason ? ` — "${st.reason}"` : ""}
              </Badge>
            );
          })}
        </div>
      )}

      {showDecision && (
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
              title={sendCheckBlocked ? "Must pass source verification before approving" : undefined}
              onClick={() => void decide(true)}
            >
              {busy ? <Spinner size={12} /> : <Check size={13} />}
              {busy ? "Working…" : "Approve"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || paused}
              onClick={() => void decide(false)}
            >
              <X size={13} />
              Decline
            </Button>
          </div>
        </div>
      )}

      {previewOpen && (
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
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setPreviewOpen(false)}
              >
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
                  title={sendCheckBlocked ? "Must pass source verification before approving" : undefined}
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
      )}
    </motion.div>
  );
}

/**
 * The card of an approval in the feed. The message only says what was asked, never what became of it, and the live
 * list holds only what this person can decide now. Anything else is looked up, and shows no status until it is known.
 */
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

  // Looked up again whenever the room's list or the run moves on, until it is settled or out of this person's sight.
  useEffect(() => {
    if (!approvalId || isLive || settledRef.current) return;
    let alive = true;
    api
      .approval(approvalId)
      .then((a) => {
        if (!alive) return;
        settledRef.current = a.status !== "pending";
        setKnown(a);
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

  const approval: Approval = live ?? {
    approval_id: approvalId || message.message_id,
    task_id: message.task_id ?? "",
    space_id: typeof body.space_id === "string" ? body.space_id : undefined,
    approver: String(body.approver ?? ""),
    tool: String(body.tool ?? ""),
    summary: (body.summary as Record<string, any>) ?? body,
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

/* ---------- Thread summary bar on parent messages ---------- */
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

/** An icon button under a message. The label is its tooltip and what a screen reader says. */
function ActBtn({
  icon,
  label,
  title,
  active,
  onClick,
}: {
  icon: React.ReactNode;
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

/* ---------- Agent Answer Card ---------- */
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
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null);
  const [copied, setCopied] = useState(false);

  const text = String(message.body?.text ?? "");
  const sources: SourceCitation[] = Array.isArray(message.body?.sources)
    ? message.body.sources
    : [];
  const artifacts: Artifact[] = useMemo(() => {
    const raw = Array.isArray(message.body?.artifacts) ? message.body.artifacts : [];
    if (raw.length === 0) return [];
    const byId = new Map(files.map((f) => [f.artifact_id, f]));
    const out: Artifact[] = [];
    for (const item of raw) {
      if (typeof item === "string" && item.trim()) {
        const found = byId.get(item);
        out.push(
          found ?? {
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

  const proofActions = useProofActions();
  const citations = useMemo(
    () => indexCitations(text, sources, files),
    [text, sources, files],
  );
  const outdatedFiles = useMemo<OutdatedSourceNotice[]>(
    () => computeOutdatedSources(citations, files, message.created_at),
    [citations, files, message.created_at],
  );

  const openSource = useCallback(
    (g: GroupedCitation, source: SourceCitation = g.items[0]!, claimContext?: string) => {
      const target: CitationTarget = {
        source,
        allSources: g.items,
        label: g.label,
        artifactId: g.artifactId,
        messageId: message.message_id,
        taskId: message.task_id,
        ...(claimContext ? { claimContext } : {}),
      };
      if (proofActions && !inThread) {
        proofActions.openProof({
          message,
          tab: "sources",
          citation: target,
          citations,
          outdatedFiles,
        });
        return;
      }
      onInspectCitation?.(target);
    },
    [proofActions, inThread, message, citations, outdatedFiles, onInspectCitation],
  );
  const openAllSources = useMemo(
    () =>
      proofActions && !inThread
        ? () =>
            proofActions.openProof({
              message,
              tab: "sources",
              citations,
              outdatedFiles,
            })
        : undefined,
    [proofActions, inThread, message, citations, outdatedFiles],
  );
  const openUncitedSources = useMemo(
    () =>
      proofActions && !inThread
        ? () => {
            const firstOther = citations.others[0];
            proofActions.openProof({
              message,
              tab: "sources",
              expandUncited: true,
              citation: firstOther
                ? {
                    source: firstOther.items[0]!,
                    allSources: firstOther.items,
                    label: firstOther.label,
                    artifactId: firstOther.artifactId,
                    messageId: message.message_id,
                    taskId: message.task_id,
                  }
                : null,
              citations,
              outdatedFiles,
            });
          }
        : undefined,
    [proofActions, inThread, message, citations, outdatedFiles],
  );
  const sourceRef = useCallback(
    (id: string): SourceRef | null => {
      const hit = onInspectCitation || proofActions ? citations.resolve(id) : null;
      return hit && { n: hit.n, label: hit.group.label, open: (ctx) => openSource(hit.group, hit.source, ctx) };
    },
    [onInspectCitation, proofActions, citations, openSource],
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

  const scenarioArtifacts = useMemo(
    () => artifacts.filter((a) => isScenarioArtifact(a)),
    [artifacts],
  );
  const diagramArtifacts = useMemo(
    () => artifacts.filter((a) => isDiagramArtifact(a)),
    [artifacts],
  );
  const nonScenarioArtifacts = useMemo(
    () => artifacts.filter((a) => !isScenarioArtifact(a) && !isDiagramArtifact(a)),
    [artifacts],
  );

  const inlineImages = useMemo(
    () =>
      artifacts.filter(
        (a) =>
          a.render_mode === "image" ||
          a.kind === "image" ||
          /\.(png|jpe?g|webp|gif)$/i.test(a.name || ""),
      ),
    [artifacts],
  );

  const copyAnswer = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const rawModel = String(message.body?.model_used || message.body?.model_id || "");
  const rawThinking = String(message.body?.thinking_level || "") as ThinkingLevel | "";
  const rawUsage = message.body?.usage as
    | { total_tokens?: number; cost_usd?: number; latency_ms?: number }
    | undefined;
  const turnModelMeta = useMemo(() => {
    const parts: string[] = [];
    if (rawModel) parts.push(formatModelShortName(rawModel, modelsCatalog));
    if (rawThinking && rawThinking in THINKING_LABELS) {
      parts.push(`Thinking: ${THINKING_LABELS[rawThinking]}`);
    }
    if (rawUsage?.total_tokens && rawUsage.total_tokens > 0) {
      parts.push(`${rawUsage.total_tokens.toLocaleString()} tok`);
    }
    if (rawUsage?.cost_usd && rawUsage.cost_usd > 0) {
      parts.push(`$${rawUsage.cost_usd.toFixed(4)}`);
    }
    if (rawUsage?.latency_ms && rawUsage.latency_ms > 0) {
      parts.push(`${(rawUsage.latency_ms / 1000).toFixed(1)}s`);
    }
    return parts.join(" · ");
  }, [rawModel, rawThinking, rawUsage, modelsCatalog]);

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

      {typeof message.body?.thinking === "string" && message.body.thinking.trim() && (
        <ThinkingLine text={message.body.thinking} />
      )}

      <div className="ai-body">
        <Markdown content={text} refs={sourceRef} />
      </div>

      {/* Inline charts */}
      {inlineCharts.map((c) => (
        <div key={c.id} style={{ marginTop: 10 }}>
          <InlineChart spec={c.spec} />
        </div>
      ))}

      {/* Inline images */}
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

      {/* Inline scenario calculator cards */}
      {scenarioArtifacts.map((sc) => (
        <ScenarioChatCard
          key={sc.artifact_id}
          artifact={sc}
          onInspectDetails={onOpenArtifact}
        />
      ))}

      {/* Inline collaborative diagram cards */}
      {diagramArtifacts.map((dg) => (
        <DiagramChatCard
          key={dg.artifact_id}
          artifact={dg}
          onInspectDetails={onOpenArtifact}
        />
      ))}

      {/* Produced artifacts */}
      {nonScenarioArtifacts.length > 0 && (
        <div className="artifact-chips">
          {nonScenarioArtifacts.map((a) => (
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
                {a.version && <Badge variant="outline" className="shrink-0">v{a.version}</Badge>}
                {a.size_bytes ? (
                  <span className="lbl shrink-0">{formatBytes(a.size_bytes)}</span>
                ) : null}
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
          ))}
        </div>
      )}

      <div className="answer-proof-bar">
        <MessageStatusSlots message={message} />
        {(onInspectCitation || proofActions) && (
          <CiteStrip
            index={citations}
            onOpen={(g) => openSource(g)}
            onOpenAll={openAllSources}
            onOpenUncited={openUncitedSources}
          />
        )}
      </div>

      {!inThread && onOpenThread && (
        <ThreadSummaryBar
          message={message}
          people={people}
          unread={threadUnread}
          onOpen={onOpenThread}
        />
      )}

      {/* The everyday actions as icons; the rest, including what features add, under "More" */}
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
        {onShare && (
          <ActBtn icon={<Share2 size={14} />} label="Share" onClick={() => onShare(message)} />
        )}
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
    </article>
    </MenuSlotContext.Provider>
    </MessageVerificationScope>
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
  const items = (Array.isArray(attachments) ? attachments : []) as { artifact_id?: string; name?: string; title?: string }[];
  if (items.length === 0) return null;
  return (
    <div className="msg-attachments">
      {items.map((att, idx) => {
        if (!att.artifact_id) return null;
        const resolved = files.find((f) => f.artifact_id === att.artifact_id) ?? (att as Artifact);
        if (isScenarioArtifact(resolved)) {
          return (
            <ScenarioChatCard
              key={`${att.artifact_id}-${idx}`}
              artifact={resolved}
              onInspectDetails={onOpenArtifact}
            />
          );
        }
        if (isDiagramArtifact(resolved)) {
          return (
            <DiagramChatCard
              key={`${att.artifact_id}-${idx}`}
              artifact={resolved}
              onInspectDetails={onOpenArtifact}
            />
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

/* ---------- Optimistic pending / failed message bubble ---------- */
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
        status !== "failed" && "is-optimistic",
        status === "failed" && "is-send-failed",
      )}
      data-testid="conclave-optimistic-message"
      data-send-status={status}
    >
      <Avatar pid={me} name={displayName} />
      <div className="msg-chat-body">
        <div className="msg-chat-meta">
          <strong>{displayName}</strong>
          <span className="lbl">
            {status === "uploading"
              ? "Uploading…"
              : status === "sending"
                ? "Sending…"
                : time(createdAt)}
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
          <div className="trace-foot" style={{ marginTop: 4 }}>
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
              <Spinner size={12} className="shrink-0 opacity-70" />
              <span>{status === "uploading" ? "Uploading files…" : "Starting…"}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- Unified Message Row ---------- */
export function MessageRow({
  message,
  me,
  people,
  files,
  approvals = [],
  taskStatuses = {},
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
  onRerun,
}: {
  message: Message;
  me: string;
  people: Person[];
  files: Artifact[];
  approvals?: Approval[];
  taskStatuses?: Record<string, string>;
  /** This prompt's run while it is streaming. */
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
  onRerun?: (message: Message) => void;
}) {
  if (message.kind === "event") {
    const text = String(message.body?.text ?? message.body?.event ?? "Space update");
    const artifactId = message.body?.artifact_id as string | undefined;
    return (
      <div className="msg-event">
        <span>{text}</span>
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

  if (message.kind === "task" && message.task_id) {
    const rawModel = String(message.body?.model_id || message.body?.model_used || "");
    const rawThink = String(message.body?.thinking_level || "") as ThinkingLevel | "";
    const meta = [
      rawModel ? formatModelShortName(rawModel, modelsCatalog) : "",
      rawThink && rawThink in THINKING_LABELS ? THINKING_LABELS[rawThink] : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const mine = message.author === me;
    const askerName = String(message.body?.author_name || nameOf(people, message.author));
    return (
      <div
        id={inThread ? undefined : `msg-${message.message_id}`}
        className={cn("task-turn", focused && "msg-focus-ring")}
      >
        <div className={cn("msg-chat", mine && "is-me")}>
          <Avatar pid={message.author} name={askerName} />
          <div className="msg-chat-body">
            <div className="msg-chat-meta">
              <strong>{askerName}</strong>
              <span className="lbl">{time(message.created_at)}</span>
            </div>
            <div className="msg-chat-text">
              {String(message.body?.prompt || message.body?.text || "Agent task")}
            </div>
            <AttachmentList attachments={message.body?.attachments} files={files} onOpenArtifact={onOpenArtifact} />
            {(meta || (!inThread && onOpenThread)) && (
              <div className="msg-chat-actions">
                {meta && <span className="turn-model-meta">{meta}</span>}
                {!inThread && onOpenThread && (
                  <ActBtn
                    icon={<MessageSquare size={13} />}
                    label={`Reply${message.reply_count ? ` (${message.reply_count})` : ""}`}
                    onClick={() => onOpenThread(message)}
                  />
                )}
              </div>
            )}
            {!inThread && onOpenThread && (
              <ThreadSummaryBar
                message={message}
                people={people}
                unread={threadUnread}
                onOpen={onOpenThread}
              />
            )}
          </div>
        </div>
        <TaskRun
          taskId={message.task_id}
          startedAt={message.created_at}
          knownStatus={taskStatuses[message.task_id]}
          draft={draft}
          inThread={inThread}
          threadRootId={message.thread_root_id}
          onOpenTask={onOpenTask}
          onCancel={onCancelTask}
        />
      </div>
    );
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

  // Regular human chat message
  const isMe = message.author === me;
  const displayName = String(message.body?.author_name || nameOf(people, message.author));
  const text = String(message.body?.text ?? message.body?.prompt ?? "");
  const attachedArtifactId = message.body?.artifact_id as string | undefined;
  const attachedName = message.body?.file_name as string | undefined;
  const hasError = Boolean(message.body?.error);
  const showChatActions = Boolean((!inThread && onOpenThread) || onPin || (!inThread && onDiverge));

  return (
    <div
      id={inThread ? undefined : `msg-${message.message_id}`}
      className={cn("msg-chat", isMe && "is-me", inThread && "in-thread", focused && "msg-focus-ring")}
    >
      <Avatar pid={message.author} name={displayName} />
      <div className="msg-chat-body">
        <div className="msg-chat-meta">
          <strong>{displayName}</strong>
          <span className="lbl">{time(message.created_at)}</span>
        </div>
        {hasError && (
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
        {!inThread && onOpenThread && (
          <ThreadSummaryBar
            message={message}
            people={people}
            unread={threadUnread}
            onOpen={onOpenThread}
          />
        )}
        {showChatActions && (
          <div className="msg-chat-actions">
            {!inThread && onOpenThread && (
              <ActBtn
                icon={<MessageSquare size={13} />}
                label={`Reply${message.reply_count ? ` (${message.reply_count})` : ""}`}
                onClick={() => onOpenThread(message)}
              />
            )}
            {onPin && (
              <ActBtn
                icon={<Pin size={13} />}
                label={pinnedMemory ? "Pinned" : "Pin"}
                title={pinnedMemory ? "Pinned for the agents. Click to unpin." : "Pin for the agents"}
                active={Boolean(pinnedMemory)}
                onClick={() => {
                  if (pinnedMemory && onUnpin) onUnpin(pinnedMemory.memory_id);
                  else onPin(message);
                }}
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
    </div>
  );
}

export const MemoMessageRow = memo(MessageRow);

const VIRTUAL_THRESHOLD = 140;
const OVERSCAN_PX = 1000;
const ROW_GAP_PX = 20;

function estimateRowHeight(m: Message): number {
  if (m.kind === "event") return 42;
  if (m.kind === "task") return 220;
  if (m.kind === "approval") return 136;
  if (m.kind === "agent") return 190;
  return 88;
}

function lowerBound(offsets: number[], target: number): number {
  let lo = 0;
  let hi = offsets.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid + 1]! <= target) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo);
}

export type MessageFeedHandle = {
  captureAnchor: () => void;
  scrollToMessage: (messageId: string, opts?: { align?: "center" | "top" }) => void;
  scrollToBottom: (force?: boolean) => void;
  /** Viewport-relative top offset of each requested message id (works for virtualized rooms too). */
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
  drafts: Record<string, StreamDraft>;
  modelsCatalog?: ModelsCatalog;
  pinnedByMessageId: Map<string, RoomMemory>;
  onNearTop?: () => void;
  onNearBottom?: () => void;
  /** Whether the feed is keeping up with new content, or the reader has moved away from the end. */
  onFollowChange?: (following: boolean) => void;
  onInspectCitation: (target: CitationTarget) => void;
  onOpenArtifact: (artifactId: string) => void;
  onOpenThread: (message: Message) => void;
  onOpenTask: (taskId: string) => void;
  onCancelTask: (taskId: string) => void;
  /** Left out in a room that can only be read. */
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare: (message: Message) => void;
  onDiverge?: (message: Message) => void;
  onLineage: (message: Message) => void;
  onApprovalDecided: (updated: Approval) => void;
  onRerun?: (message: Message) => void;
};

/**
 * Scroll-anchored, windowed message list.
 * Keeps the reading position steady while older pages prepend and while images or charts
 * asynchronously change height, and windows DOM nodes cleanly for 5,000+ message rooms.
 */
export const MessageFeedList = forwardRef<MessageFeedHandle, MessageFeedListProps>(
  function MessageFeedList(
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
      onRerun,
    },
    ref,
  ) {
    const stackRef = useRef<HTMLDivElement>(null);
    const heightMapRef = useRef<Map<string, number>>(new Map());
    const nodeMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
    const observerRef = useRef<ResizeObserver | null>(null);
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
    const suppressUntilRef = useRef(0);
    const programmaticRef = useRef(false);
    const programmaticTargetRef = useRef(0);
    const progTimerRef = useRef<number | undefined>(undefined);
    const bottomRafRef = useRef<number | null>(null);
    const rafScrollRef = useRef<number | null>(null);
    const rafMeasureRef = useRef<number | null>(null);
    const lastTopRef = useRef(0);
    const callbacksRef = useRef({ onNearTop, onNearBottom, onFollowChange });
    callbacksRef.current = { onNearTop, onNearBottom, onFollowChange };

    const [viewport, setViewport] = useState({ scrollTop: 0, clientHeight: 800 });
    const [measureTick, setMeasureTick] = useState(0);
    const [layoutTick, setLayoutTick] = useState(0);

    const virtualized = messages.length > VIRTUAL_THRESHOLD;
    const virtualizedRef = useRef(virtualized);
    virtualizedRef.current = virtualized;

    const cancelPendingBottomScroll = useCallback(() => {
      if (bottomRafRef.current !== null) {
        cancelAnimationFrame(bottomRafRef.current);
        bottomRafRef.current = null;
      }
    }, []);

    // Reset measurements when switching rooms
    useEffect(() => {
      cancelPendingBottomScroll();
      heightMapRef.current.clear();
      anchorRef.current = null;
      pendingPrependRef.current = null;
      pendingFocusRef.current = null;
      atBottomRef.current = true;
      setViewport({ scrollTop: 0, clientHeight: feedRef.current?.clientHeight || 800 });
      return () => cancelPendingBottomScroll();
    }, [spaceId, feedRef, cancelPendingBottomScroll]);

    const findVisibleAnchor = useCallback((): { id: string; offsetFromTop: number } | null => {
      const feedEl = feedRef.current;
      const stackEl = stackRef.current;
      if (!feedEl || !stackEl) return null;
      const feedRect = feedEl.getBoundingClientRect();
      const slots = stackEl.querySelectorAll<HTMLElement>("[data-message-id]");
      for (const el of slots) {
        const rect = el.getBoundingClientRect();
        if (rect.bottom > feedRect.top + 1) {
          const id = el.dataset.messageId;
          if (id) return { id, offsetFromTop: rect.top - feedRect.top };
        }
      }
      return null;
    }, [feedRef]);

    const setScrollTopProgrammatic = useCallback(
      (nextTop: number, suppressMs = 200) => {
        const feedEl = feedRef.current;
        if (!feedEl) return;
        const maxTop = Math.max(0, feedEl.scrollHeight - feedEl.clientHeight);
        const clamped = Math.min(maxTop, Math.max(0, nextTop));
        programmaticRef.current = true;
        programmaticTargetRef.current = clamped;
        window.clearTimeout(progTimerRef.current);
        suppressUntilRef.current = Math.max(
          suppressUntilRef.current,
          performance.now() + suppressMs,
        );
        feedEl.scrollTop = clamped;
        programmaticTargetRef.current = feedEl.scrollTop;
        progTimerRef.current = window.setTimeout(() => {
          programmaticRef.current = false;
        }, 16);
      },
      [feedRef],
    );

    useLayoutEffect(() => {
      if (!virtualized) return;
      const feedEl = feedRef.current;
      if (feedEl) {
        setViewport({ scrollTop: feedEl.scrollTop, clientHeight: feedEl.clientHeight });
      }
    }, [virtualized, feedRef]);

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
            if (!atBottomRef.current) return;
            const cur = feedRef.current;
            if (!cur) return;
            setScrollTopProgrammatic(cur.scrollHeight, 120);
            if (virtualizedRef.current) {
              setViewport({ scrollTop: cur.scrollTop, clientHeight: cur.clientHeight });
            }
          });
        }
      },
      [feedRef, setScrollTopProgrammatic, cancelPendingBottomScroll],
    );

    // Prefix-sum offsets for virtualized rooms (>140 messages)
    const offsets = useMemo(() => {
      if (!virtualized) return null;
      const arr = new Array<number>(messages.length + 1);
      arr[0] = 0;
      const map = heightMapRef.current;
      for (let i = 0; i < messages.length; i++) {
        const m = messages[i]!;
        const h = map.get(m.message_id) ?? estimateRowHeight(m) + ROW_GAP_PX;
        arr[i + 1] = arr[i]! + h;
      }
      return arr;
      // measureTick intentionally triggers recomputation after ResizeObserver updates heightMapRef
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [virtualized, messages, measureTick]);

    const offsetsRef = useRef<number[] | null>(null);
    offsetsRef.current = offsets;
    const messagesRef = useRef<Message[]>(messages);
    messagesRef.current = messages;

    const listTopInFeed = useCallback(() => {
      const feedEl = feedRef.current;
      const stackEl = stackRef.current;
      if (!feedEl || !stackEl) return 0;
      return stackEl.getBoundingClientRect().top - feedEl.getBoundingClientRect().top + feedEl.scrollTop;
    }, [feedRef]);

    const getMessageTops = useCallback(
      (messageIds: readonly string[]): Map<string, number> => {
        const out = new Map<string, number>();
        const feedEl = feedRef.current;
        if (!feedEl || messageIds.length === 0) return out;
        const feedRect = feedEl.getBoundingClientRect();
        const want = new Set(messageIds);
        const curOffsets = offsetsRef.current;
        const baseOffset = curOffsets ? listTopInFeed() - feedEl.scrollTop : 0;

        for (const id of messageIds) {
          const node = nodeMapRef.current.get(id);
          if (node && node.isConnected) {
            out.set(id, node.getBoundingClientRect().top - feedRect.top);
          }
        }

        if (curOffsets && out.size < want.size) {
          const msgs = messagesRef.current;
          for (let i = 0; i < msgs.length; i++) {
            const id = msgs[i]!.message_id;
            if (!want.has(id) || out.has(id)) continue;
            out.set(id, baseOffset + curOffsets[i]!);
          }
        }
        return out;
      },
      [feedRef, listTopInFeed],
    );

    useImperativeHandle(
      ref,
      () => ({ captureAnchor, scrollToMessage, scrollToBottom, getMessageTops }),
      [captureAnchor, scrollToMessage, scrollToBottom, getMessageTops],
    );

    const windowRange = useMemo(() => {
      if (!virtualized || !offsets || messages.length === 0) {
        return { start: 0, end: Math.max(0, messages.length - 1), topSpacer: 0, bottomSpacer: 0 };
      }
      const listTop = listTopInFeed();
      const relTop = Math.max(0, viewport.scrollTop - listTop);
      const minPx = Math.max(0, relTop - OVERSCAN_PX);
      const maxPx = relTop + Math.max(300, viewport.clientHeight) + OVERSCAN_PX;
      const start = lowerBound(offsets, minPx);
      const end = Math.min(messages.length - 1, lowerBound(offsets, maxPx) + 2);
      const total = offsets[messages.length]!;
      return {
        start,
        end,
        topSpacer: offsets[start]!,
        bottomSpacer: Math.max(0, total - offsets[end + 1]!),
      };
    }, [virtualized, offsets, messages.length, viewport.scrollTop, viewport.clientHeight, listTopInFeed]);

    // Single shared ResizeObserver keeps height measurements exact and holds scroll steady
    // whenever images, charts, or newly mounted rows above the viewport change height.
    useEffect(() => {
      if (typeof ResizeObserver === "undefined") return;
      const ro = new ResizeObserver((entries) => {
        const feedEl = feedRef.current;
        let anyChanged = false;
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          const mid = el.dataset.messageId;
          if (!mid) continue;
          const nextH = Math.round(
            entry.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height,
          );
          if (nextH <= 0) continue;
          const prevH = heightMapRef.current.get(mid);
          if (prevH !== nextH) {
            heightMapRef.current.set(mid, nextH);
            anyChanged = true;
          }
        }
        if (!anyChanged || !feedEl) return;

        if (!pendingPrependRef.current && !pendingFocusRef.current) {
          if (atBottomRef.current) {
            setScrollTopProgrammatic(feedEl.scrollHeight - feedEl.clientHeight, 100);
          } else if (anchorRef.current) {
            const anchorEl = nodeMapRef.current.get(anchorRef.current.id);
            if (anchorEl && anchorEl.isConnected) {
              const curOffset =
                anchorEl.getBoundingClientRect().top - feedEl.getBoundingClientRect().top;
              const drift = curOffset - anchorRef.current.offsetFromTop;
              if (Math.abs(drift) > 0.5) {
                setScrollTopProgrammatic(feedEl.scrollTop + drift, 150);
              }
            }
          }
        }

        if (virtualizedRef.current && rafMeasureRef.current === null) {
          rafMeasureRef.current = requestAnimationFrame(() => {
            rafMeasureRef.current = null;
            setMeasureTick((t) => t + 1);
          });
        }
      });
      observerRef.current = ro;
      for (const node of nodeMapRef.current.values()) {
        ro.observe(node);
      }
      return () => {
        ro.disconnect();
        observerRef.current = null;
        if (rafMeasureRef.current !== null) {
          cancelAnimationFrame(rafMeasureRef.current);
          rafMeasureRef.current = null;
        }
      };
    }, [feedRef, setScrollTopProgrammatic]);

    const registerSlot = useCallback(
      (messageId: string) => (el: HTMLDivElement | null) => {
        const prev = nodeMapRef.current.get(messageId);
        if (prev && prev !== el) {
          observerRef.current?.unobserve(prev);
          nodeMapRef.current.delete(messageId);
        }
        if (el) {
          nodeMapRef.current.set(messageId, el);
          observerRef.current?.observe(el);
          const h = Math.round(el.getBoundingClientRect().height);
          if (h > 0) heightMapRef.current.set(messageId, h);
        }
      },
      [],
    );

    // Scroll listener on the feed container: tracks anchor, updates virtual window, triggers edge paging
    useEffect(() => {
      const feedEl = feedRef.current;
      if (!feedEl) return;
      const handleScroll = () => {
        const distFromBottom = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
        const isOurProgrammaticScroll =
          programmaticRef.current &&
          Math.abs(feedEl.scrollTop - programmaticTargetRef.current) <= 4;
        if (!isOurProgrammaticScroll) {
          programmaticRef.current = false;
          cancelPendingBottomScroll();
          // Content growing below also leaves the end, so only moving up counts as the reader leaving it.
          atBottomRef.current =
            feedEl.scrollTop < lastTopRef.current
              ? distFromBottom < 4
              : atBottomRef.current || distFromBottom < 80;
          const visible = findVisibleAnchor();
          if (visible) anchorRef.current = visible;
          callbacksRef.current.onFollowChange?.(atBottomRef.current);
        }
        lastTopRef.current = feedEl.scrollTop;
        if (virtualizedRef.current && rafScrollRef.current === null) {
          rafScrollRef.current = requestAnimationFrame(() => {
            rafScrollRef.current = null;
            setViewport({ scrollTop: feedEl.scrollTop, clientHeight: feedEl.clientHeight });
          });
        }
        if (performance.now() >= suppressUntilRef.current && !programmaticRef.current) {
          if (feedEl.scrollTop < 240) {
            callbacksRef.current.onNearTop?.();
          }
          if (distFromBottom < 240) {
            callbacksRef.current.onNearBottom?.();
          }
        }
      };
      feedEl.addEventListener("scroll", handleScroll, { passive: true });
      const ro =
        typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(() => {
              setViewport((prev) =>
                prev.clientHeight === feedEl.clientHeight
                  ? prev
                  : { scrollTop: feedEl.scrollTop, clientHeight: feedEl.clientHeight },
              );
            })
          : null;
      ro?.observe(feedEl);
      return () => {
        feedEl.removeEventListener("scroll", handleScroll);
        ro?.disconnect();
        if (rafScrollRef.current !== null) {
          cancelAnimationFrame(rafScrollRef.current);
          rafScrollRef.current = null;
        }
      };
    }, [feedRef, findVisibleAnchor, cancelPendingBottomScroll]);

    // The live answer grows below the list, so follow the whole conversation and not only its rows.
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
      // Opening a step is reading: hold it where it is instead of jumping past it.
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

    // Synchronous pre-paint scroll restoration on prepend and jump-to-message
    useLayoutEffect(() => {
      const feedEl = feedRef.current;
      if (!feedEl) return;

      const prep = pendingPrependRef.current;
      if (prep) {
        const anchorEl = prep.id ? nodeMapRef.current.get(prep.id) : null;
        if (anchorEl && anchorEl.isConnected) {
          const curOffset =
            anchorEl.getBoundingClientRect().top - feedEl.getBoundingClientRect().top;
          const drift = curOffset - prep.offsetFromTop;
          if (Math.abs(drift) > 0.5) {
            setScrollTopProgrammatic(feedEl.scrollTop + drift, 260);
          }
          anchorRef.current = { id: prep.id, offsetFromTop: prep.offsetFromTop };
          pendingPrependRef.current = null;
        } else if (prep.attempts < 2) {
          const deltaH = feedEl.scrollHeight - prep.prevScrollHeight;
          const targetTop = Math.max(0, prep.prevScrollTop + deltaH);
          setScrollTopProgrammatic(targetTop, 260);
          prep.attempts += 1;
          if (virtualized) {
            setViewport({ scrollTop: feedEl.scrollTop, clientHeight: feedEl.clientHeight });
          } else {
            pendingPrependRef.current = null;
          }
        } else {
          pendingPrependRef.current = null;
        }
        return;
      }

      const focus = pendingFocusRef.current;
      if (focus) {
        const targetEl = nodeMapRef.current.get(focus.id);
        if (targetEl && targetEl.isConnected) {
          const feedRect = feedEl.getBoundingClientRect();
          const elRect = targetEl.getBoundingClientRect();
          const elTopInFeed = elRect.top - feedRect.top + feedEl.scrollTop;
          const desiredTop =
            focus.align === "top"
              ? Math.max(0, elTopInFeed - 28)
              : Math.max(0, elTopInFeed - Math.max(40, (feedEl.clientHeight - elRect.height) / 2));
          setScrollTopProgrammatic(desiredTop, 350);
          const finalRect = targetEl.getBoundingClientRect();
          anchorRef.current = {
            id: focus.id,
            offsetFromTop: finalRect.top - feedEl.getBoundingClientRect().top,
          };
          pendingFocusRef.current = null;
        } else if (focus.attempts < 2 && virtualized && offsets) {
          const idx = messages.findIndex((m) => m.message_id === focus.id);
          if (idx >= 0) {
            const approxTop =
              focus.align === "top"
                ? Math.max(0, listTopInFeed() + offsets[idx]! - 28)
                : Math.max(0, listTopInFeed() + offsets[idx]! - feedEl.clientHeight * 0.4);
            setScrollTopProgrammatic(approxTop, 350);
            focus.attempts += 1;
            setViewport({ scrollTop: feedEl.scrollTop, clientHeight: feedEl.clientHeight });
          } else {
            pendingFocusRef.current = null;
          }
        } else {
          pendingFocusRef.current = null;
        }
      }
    }, [
      messages,
      viewport.scrollTop,
      layoutTick,
      virtualized,
      offsets,
      feedRef,
      listTopInFeed,
      setScrollTopProgrammatic,
    ]);

    const visibleMessages = useMemo(
      () =>
        messages.length === 0
          ? []
          : messages.slice(windowRange.start, windowRange.end + 1),
      [messages, windowRange.start, windowRange.end],
    );

    return (
      <div
        ref={stackRef}
        className="feed-list-stack"
        data-virtualized={virtualized ? "true" : "false"}
        data-total-messages={messages.length}
        data-rendered-messages={visibleMessages.length}
        style={{ display: "flex", flexDirection: "column", width: "100%", minWidth: 0 }}
      >
        {windowRange.topSpacer > 0 && (
          <div
            style={{ height: windowRange.topSpacer, flexShrink: 0 }}
            aria-hidden="true"
            data-testid="feed-top-spacer"
          />
        )}

        {visibleMessages.map((m, idx) => {
          const isHighlighted = highlightedMessageId === m.message_id;
          const absIdx = windowRange.start + idx;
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
          const slotPaddingBottom = isLastWithLiveStream ? 0 : isFollowedByOwnAnswer ? 6 : ROW_GAP_PX;
          return (
            <div
              key={m.message_id}
              ref={registerSlot(m.message_id)}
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
                  onRerun={onRerun}
                />
              </div>
            </div>
          );
        })}

        {windowRange.bottomSpacer > 0 && (
          <div
            style={{ height: windowRange.bottomSpacer, flexShrink: 0 }}
            aria-hidden="true"
            data-testid="feed-bottom-spacer"
          />
        )}
      </div>
    );
  },
);
