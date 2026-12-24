import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  GitBranch,
  GitFork,
  Loader2,
  Mail,
  MessageSquare,
  Pin,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Wand2,
  X,
  XCircle,
} from "lucide-react";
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

import {
  api,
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
import {
  cn,
  dateTime,
  formatApprovalAction,
  formatBytes,
  findCitation,
  groupCitations,
  type GroupedCitation,
  humanToolName,
  nameOf,
  time,
  toolCategory,
} from "@/lib/utils";
import { useSpace } from "@/lib/space-context";
import { MessageActionSlots, MessageStatusSlots } from "../slots/message-slots";
import { ScenarioChatCard } from "../scenarios/ScenarioCard";
import { isScenarioArtifact } from "@/lib/scenarios";
import { MessageVerificationScope } from "../verification/ClaimHighlightContext";
import { SendCheckPanel } from "../verification/SendCheckPanel";
import { ResetPythonButton } from "./ResetPythonButton";
import { Avatar, Badge, Button } from "../ui/primitives";
import type { CitationTarget } from "../viewers/CitationDrawer";
import { InlineChart } from "../viewers/InlineChart";
import { Markdown, type SourceRef } from "../viewers/Markdown";

function CategoryIcon({ tool, size = 12 }: { tool?: string | null; size?: number }) {
  const cat = toolCategory(tool);
  if (cat === "data") return <Database size={size} />;
  if (cat === "docs") return <FileSearch size={size} />;
  if (cat === "sandbox") return <Code2 size={size} />;
  if (cat === "action") return <Mail size={size} />;
  if (cat === "skill") return <Wand2 size={size} />;
  if (cat === "delegate") return <Bot size={size} />;
  return <FileText size={size} />;
}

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

/* ---------- Categorized Tool Step Row ---------- */
function StepRow({
  step,
}: {
  step: {
    id: string;
    tool: string;
    label: string;
    role?: string;
    status: string;
    args?: string;
    detail?: string;
    error?: string;
  };
}) {
  const [expanded, setExpanded] = useState(false);
  const hasPayload = Boolean(step.args || step.detail || step.error);
  const isRunning = step.status === "running" || step.status === "waiting";
  const isFailed = step.status === "failed";
  const cat = toolCategory(step.tool);

  return (
    <div className={cn("step-item", `cat-${cat}`, `st-${step.status}`)}>
      <button
        type="button"
        className="step-item-head step-stack-item-btn"
        onClick={() => hasPayload && setExpanded((e) => !e)}
        style={{
          cursor: hasPayload ? "pointer" : "default",
          width: "100%",
          border: 0,
          background: "transparent",
          textAlign: "left",
        }}
      >
        <span className="step-status-ico">
          {isRunning ? (
            <Loader2 size={12} className="animate-spin text-blue-500" />
          ) : isFailed ? (
            <XCircle size={12} style={{ color: "var(--alert-ink)" }} />
          ) : (
            <CheckCircle2 size={12} style={{ color: "var(--ok)" }} />
          )}
        </span>
        <span className={cn("step-cat-badge", `cat-${cat}`)}>
          <CategoryIcon tool={step.tool} size={11} />
        </span>
        <span className="step-label">
          {step.label || humanToolName(step.tool)}
        </span>
        {step.role && step.role !== "lead" && (
          <span className="step-role-tag">@{step.role}</span>
        )}
        {step.detail && !expanded && (
          <span className="step-inline-detail truncate">{step.detail}</span>
        )}
        {hasPayload && (
          <span className="step-chev">
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
        )}
      </button>
      {expanded && hasPayload && (
        <div className="step-item-body step-log-box">
          {step.args && (
            <div>
              <div className="lbl" style={{ marginBottom: 2 }}>
                Input
              </div>
              <pre className="mono">{step.args}</pre>
            </div>
          )}
          {step.detail && (
            <div>
              <div className="lbl" style={{ marginBottom: 2 }}>
                Output
              </div>
              <pre className="mono">{step.detail}</pre>
            </div>
          )}
          {step.error && (
            <div className="alert-box" style={{ padding: "6px 8px", fontSize: 12 }}>
              {step.error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Live Streaming Agent Card ---------- */
export function LiveStreamCard({
  draft,
  onOpenTask,
  onCancel,
}: {
  draft: StreamDraft;
  onOpenTask?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
}) {
  const { spaceId } = useSpace();
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stepsOpen, setStepsOpen] = useState(true);
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    startedAtRef.current = Date.now();
    setElapsedSec(0);
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [draft.task_id]);

  const runningCount = draft.activities.filter(
    (a) => a.status === "running" || a.status === "waiting",
  ).length;
  const doneCount = draft.activities.filter((a) => a.status === "done").length;

  return (
    <div className="ai-turn live-stream-card" data-testid="conclave-stream-card">
      <div className="ai-turn-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="ai-avatar is-live">
            <Sparkles size={13} />
          </span>
          <strong style={{ fontSize: 13 }}>
            Agent{draft.role && draft.role !== "lead" ? ` · @${draft.role}` : ""}
          </strong>
          <Badge variant="accent">
            <Loader2 size={10} className="animate-spin" />
            {runningCount > 0 ? "Executing tools" : "Streaming"}
          </Badge>
          <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
            <Clock size={11} />
            {elapsedSec}s
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {onOpenTask && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onOpenTask(draft.task_id)}
            >
              Details
            </Button>
          )}
          {onCancel && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onCancel(draft.task_id)}
            >
              <Square size={11} />
              Stop
            </Button>
          )}
        </div>
      </div>

      {/* Streaming reasoning panel rendered in Markdown */}
      {draft.thinking && (
        <details className="thinking-box" open={!draft.text}>
          <summary>
            <Sparkles size={12} />
            Reasoning ({draft.thinking.length.toLocaleString()} chars)
          </summary>
          <div className="thinking-md">
            <Markdown content={draft.thinking} streaming={!draft.text} />
          </div>
        </details>
      )}

      {/* Streaming answer ABOVE tool trace for instant readability */}
      {draft.text && (
        <div className="ai-body">
          <Markdown content={draft.text} streaming />
        </div>
      )}

      {/* Live steer pills */}
      {draft.steers.length > 0 && (
        <div className="steer-pill-list">
          {draft.steers.map((st) => (
            <div
              key={st.steer_id}
              className={cn("steer-bubble", st.applied ? "applied" : "unread")}
            >
              <span className="lbl" style={{ fontWeight: 600 }}>
                {st.mode === "follow_up" ? "Follow-up" : "Steer"} ({st.author}):
              </span>{" "}
              <span>{st.text}</span>{" "}
              <Badge variant={st.applied ? "success" : "warning"}>
                {st.applied ? "Read by agent" : "Queued"}
              </Badge>
            </div>
          ))}
        </div>
      )}

      {/* Rich categorized stacked tool-execution timeline */}
      {draft.activities.length > 0 && (
        <div className="step-stack">
          <button
            type="button"
            className="step-stack-toggle"
            onClick={() => setStepsOpen((o) => !o)}
          >
            {stepsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <span>
              Tool activity ({doneCount}/{draft.activities.length} complete)
            </span>
          </button>
          {stepsOpen && (
            <div className="step-stack-list">
              {draft.activities.map((a: StreamActivity) => (
                <StepRow
                  key={a.step_id}
                  step={{
                    id: a.step_id,
                    tool: a.tool,
                    label: a.label,
                    role: a.role,
                    status: a.status,
                    args: a.args_preview,
                    detail: a.detail,
                    error: a.error,
                  }}
                />
              ))}
              {draft.activities.some((a) => a.tool.startsWith("sandbox.")) && (
                <ResetPythonButton spaceId={spaceId} threadRootId={draft.thread_root_id} compact />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Task Status Card ---------- */
export function TaskCard({
  taskId,
  message,
  knownStatus,
  inThread = false,
  onOpenTask,
  onCancel,
}: {
  taskId: string;
  message: Message;
  knownStatus?: string;
  inThread?: boolean;
  onOpenTask?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
}) {
  const { spaceId } = useSpace();
  const [run, setRun] = useState<RunState | null>(null);
  const [expanded, setExpanded] = useState(false);

  const isKnownFinished = Boolean(
    knownStatus && ["done", "completed", "failed", "cancelled", "canceled"].includes(knownStatus),
  );

  useEffect(() => {
    let alive = true;
    let poll: number | undefined;

    const load = async () => {
      try {
        const state = await api.run(taskId);
        if (!alive) return;
        setRun(state);
        const terminal = ["done", "completed", "failed", "cancelled", "canceled"].includes(
          state.status,
        );
        if (!terminal && alive) {
          poll = window.setTimeout(() => void load(), 2000);
        }
      } catch {
        /* ignore transient fetch failure */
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

  const status = run?.status ?? knownStatus ?? "running";
  const steps: TaskStep[] = run?.workflow?.steps ?? [];
  const hasPythonSteps = steps.some((s) => s.tool.startsWith("sandbox."));
  const isActive = !["done", "completed", "failed", "cancelled", "canceled"].includes(status);
  const label = String(message.body?.prompt || message.body?.text || `Agent task`);

  return (
    <div className={cn("task-card", inThread && "in-thread")}>
      <div className="task-card-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
          <span
            className={cn(
              "dot",
              isActive
                ? "running"
                : status === "failed"
                  ? "failed"
                  : "done",
            )}
          />
          <span className="truncate" style={{ fontSize: 13, fontWeight: 500 }}>
            {label}
          </span>
          <Badge
            variant={
              isActive
                ? "accent"
                : status === "failed"
                  ? "destructive"
                  : status === "cancelled" || status === "canceled"
                    ? "warning"
                    : "success"
            }
          >
            {status}
          </Badge>
          {steps.length > 0 && (
            <button
              type="button"
              className="link-btn"
              onClick={() => setExpanded((e) => !e)}
            >
              {steps.length} step{steps.length === 1 ? "" : "s"}
            </button>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {isActive && onCancel && (
            <Button size="sm" variant="outline" onClick={() => onCancel(taskId)}>
              Stop
            </Button>
          )}
          {onOpenTask && (
            <Button size="sm" variant="ghost" onClick={() => onOpenTask(taskId)}>
              Inspect
              <ExternalLink size={12} />
            </Button>
          )}
        </div>
      </div>

      {hasPythonSteps && (
        <div className="task-card-foot">
          <ResetPythonButton spaceId={spaceId} threadRootId={message.thread_root_id} compact />
        </div>
      )}

      {expanded && steps.length > 0 && (
        <div className="step-stack" style={{ marginTop: 8 }}>
          <div className="step-stack-list">
            {steps.map((s) => (
              <StepRow
                key={s.stepId}
                step={{
                  id: s.stepId,
                  tool: s.tool,
                  label: s.label,
                  role: s.role,
                  status: s.status,
                  args: s.argsPreview,
                  detail: s.detail,
                  error: s.error,
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Approval Card (multi-stage + preview modal) ---------- */
export function ApprovalCard({
  approval,
  compact = false,
  onDecided,
}: {
  approval: Approval;
  compact?: boolean;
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
  const stages = approval.stages ?? [];

  const decide = async (allow: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await api.decide(approval.approval_id, allow, reason);
      setLocalStatus(updated.status);
      setLocalReason(updated.decision_reason ?? (reason.trim() || null));
      setReason("");
      toast.success(allow ? "Approval recorded" : "Action declined");
      onDecided?.(updated);
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("approval-card", compact && "is-compact")} data-testid="conclave-approval-card">
      <div className="approval-card-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <ShieldCheck size={15} style={{ color: "var(--warn-ink)" }} />
          <strong style={{ fontSize: 13.5 }}>{title}</strong>
          <Badge
            variant={
              localStatus === "approved"
                ? "success"
                : localStatus === "denied" ||
                    localStatus === "declined" ||
                    localStatus === "expired"
                  ? "destructive"
                  : "warning"
            }
          >
            {localStatus}
          </Badge>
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

      {localReason && !isPending && (
        <div className="lbl" style={{ marginTop: 6 }}>
          Decision rationale: <em>{localReason}</em>
        </div>
      )}

      {stages.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
          {stages.map((st, idx) => (
            <Badge
              key={idx}
              variant={
                st.status === "approved"
                  ? "success"
                  : st.status === "denied" || st.status === "declined"
                    ? "destructive"
                    : idx === (approval.current_stage ?? 0)
                      ? "warning"
                      : "outline"
              }
            >
              Stage {idx + 1}: {st.role}
              {st.division_id ? ` (${st.division_id})` : ""}
              {st.status ? ` · ${st.status}` : ""}
              {st.reason ? ` — "${st.reason}"` : ""}
            </Badge>
          ))}
        </div>
      )}

      {isPending && (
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
              disabled={busy || sendCheckBlocked}
              title={sendCheckBlocked ? "Must pass source verification before approving" : undefined}
              onClick={() => void decide(true)}
            >
              <Check size={13} />
              {busy ? "Working…" : "Approve"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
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
            <pre
              className="mono"
              style={{
                maxHeight: 360,
                overflow: "auto",
                padding: 12,
                borderRadius: 8,
                background: "var(--surface-subtle)",
                border: "1px solid var(--line)",
              }}
            >
              {JSON.stringify(approval.summary, null, 2)}
            </pre>
            {isPending && (
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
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
                  disabled={busy || sendCheckBlocked}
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
    </div>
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

  const groupedCitations = useMemo(
    () => groupCitations(sources, files),
    [sources, files],
  );
  const openCitation = (g: GroupedCitation) =>
    onInspectCitation?.({
      source: g.items[0]!,
      allSources: g.items,
      label: g.label,
      artifactId: g.artifactId,
      messageId: message.message_id,
      taskId: message.task_id,
    });
  const sourceRef = (id: string): SourceRef | null => {
    if (!onInspectCitation) return null;
    const i = findCitation(groupedCitations, id);
    const g = groupedCitations[i];
    return g ? { n: i + 1, label: g.label, open: () => openCitation(g) } : null;
  };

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
  const nonScenarioArtifacts = useMemo(
    () => artifacts.filter((a) => !isScenarioArtifact(a)),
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
    <MessageVerificationScope message={message}>
    <article
      id={inThread ? undefined : `msg-${message.message_id}`}
      className={cn("ai-turn", inThread && "in-thread", focused && "msg-focus-ring")}
    >
      <div className="ai-turn-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="ai-avatar">
            <Sparkles size={13} />
          </span>
          <strong style={{ fontSize: 13 }}>
            {message.author && message.author !== "agent"
              ? `Agent · ${message.author}`
              : "Conclave Agent"}
          </strong>
          {turnModelMeta && <span className="turn-model-meta">{turnModelMeta}</span>}
          <span className="lbl">{time(message.created_at)}</span>
        </div>
      </div>

      {typeof message.body?.thinking === "string" && message.body.thinking.trim() && (
        <details className="thinking-box">
          <summary>
            <Sparkles size={12} />
            Reasoning ({message.body.thinking.length.toLocaleString()} chars)
          </summary>
          <div className="thinking-md">
            <Markdown content={message.body.thinking} />
          </div>
        </details>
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

      {/* Click-to-verify grouped citations */}
      {groupedCitations.length > 0 && onInspectCitation && (
        <div className="cite-strip answer-chips">
          <span className="lbl" style={{ marginRight: 4 }}>
            Sources:
          </span>
          {groupedCitations.map((g, i) => (
            <button
              key={g.key}
              type="button"
              className="chip"
              title={`${g.label} — click to verify source against your live entitlements`}
              onClick={() => openCitation(g)}
            >
              <span className="md-ref" aria-hidden="true">{i + 1}</span>
              <span>{g.label}</span>
              <span className="lbl">{g.badge}</span>
            </button>
          ))}
        </div>
      )}

      <MessageStatusSlots message={message} />

      {!inThread && onOpenThread && (
        <ThreadSummaryBar
          message={message}
          people={people}
          unread={threadUnread}
          onOpen={onOpenThread}
        />
      )}

      {/* Action bar */}
      <div className="ai-actions">
        <button type="button" className="ai-act-btn" onClick={() => void copyAnswer()}>
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
        {!inThread && onOpenThread && (
          <button type="button" className="ai-act-btn" onClick={() => onOpenThread(message)}>
            <MessageSquare size={12} />
            Reply{message.reply_count ? ` (${message.reply_count})` : ""}
          </button>
        )}
        {onPin && (
          <button
            type="button"
            className={cn("ai-act-btn", pinnedMemory && "is-active")}
            title={pinnedMemory ? "Remove this message from pinned context" : "Pin this message to room context"}
            onClick={() => {
              if (pinnedMemory && onUnpin) onUnpin(pinnedMemory.memory_id);
              else onPin(message);
            }}
          >
            <Pin size={12} />
            {pinnedMemory ? "Pinned" : "Pin"}
          </button>
        )}
        {!inThread && onDiverge && (
          <button
            type="button"
            className="ai-act-btn"
            title="Fork this session up to this message into a new personal session"
            onClick={() => onDiverge(message)}
          >
            <GitBranch size={12} />
            Diverge from here
          </button>
        )}
        {onShare && (
          <button type="button" className="ai-act-btn" onClick={() => onShare(message)}>
            <Share2 size={12} />
            Share
          </button>
        )}
        {onLineage && (
          <button type="button" className="ai-act-btn" onClick={() => onLineage(message)}>
            <GitFork size={12} />
            Lineage
          </button>
        )}
        {!inThread && onRerun && (message.task_id || message.body?.origin_prompt) && (
          <button type="button" className="ai-act-btn" onClick={() => onRerun(message)}>
            <RotateCcw size={12} />
            {message.body?.origin_space_id ? "Re-run in room" : "Regenerate"}
          </button>
        )}
        <MessageActionSlots message={message} />
      </div>
    </article>
    </MessageVerificationScope>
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
    return (
      <div id={inThread ? undefined : `msg-${message.message_id}`} className={cn(focused && "msg-focus-ring")}>
        <TaskCard
          taskId={message.task_id}
          message={message}
          knownStatus={taskStatuses[message.task_id]}
          inThread={inThread}
          onOpenTask={onOpenTask}
          onCancel={onCancelTask}
        />
        {(meta || (!inThread && onOpenThread)) && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
            {meta && <div className="turn-model-meta">{meta}</div>}
            {!inThread && onOpenThread && (
              <button type="button" className="ai-act-btn" onClick={() => onOpenThread(message)}>
                <MessageSquare size={11} />
                Reply{message.reply_count ? ` (${message.reply_count})` : ""}
              </button>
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
    );
  }

  if (message.kind === "approval") {
    const approvalId = message.body?.approval_id as string | undefined;
    const liveApproval = approvals.find((a) => a.approval_id === approvalId);
    const effectiveApproval: Approval = liveApproval ?? {
      approval_id: approvalId ?? message.message_id,
      task_id: message.task_id ?? "",
      space_id: typeof message.body?.space_id === "string" ? message.body.space_id : undefined,
      approver: String(message.body?.approver ?? ""),
      tool: String(message.body?.tool ?? ""),
      status: String(message.body?.status ?? "pending"),
      summary: (message.body?.summary as Record<string, any>) ?? message.body ?? {},
      stages: message.body?.stages,
      current_stage: message.body?.current_stage,
      expires_at: message.body?.expires_at ?? null,
      decision_reason: message.body?.decision_reason ?? null,
    };
    return (
      <ApprovalCard
        approval={effectiveApproval}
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
  const attachments = Array.isArray(message.body?.attachments)
    ? (message.body.attachments as { artifact_id?: string; name?: string; title?: string }[])
    : [];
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
        {attachments.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6, minWidth: 0, maxWidth: "100%" }}>
            {attachments.map((att, idx) => {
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
              return (
                <button
                  key={`${att.artifact_id}-${idx}`}
                  type="button"
                  className="chip"
                  style={{ alignSelf: "flex-start" }}
                  title={att.title || att.name || "Open attachment"}
                  onClick={() => onOpenArtifact?.(att.artifact_id!)}
                >
                  <FileText size={12} />
                  <span>{att.title || att.name || "Open attachment"}</span>
                </button>
              );
            })}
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
        {showChatActions && (
          <div className="msg-chat-actions">
            {!inThread && onOpenThread && (
              <button
                type="button"
                className="ai-act-btn"
                onClick={() => onOpenThread(message)}
              >
                <MessageSquare size={11} />
                Reply{message.reply_count ? ` (${message.reply_count})` : ""}
              </button>
            )}
            {onPin && (
              <button
                type="button"
                className={cn("ai-act-btn", pinnedMemory && "is-active")}
                title={pinnedMemory ? "Remove this message from pinned context" : "Pin this message to room context"}
                onClick={() => {
                  if (pinnedMemory && onUnpin) onUnpin(pinnedMemory.memory_id);
                  else onPin(message);
                }}
              >
                <Pin size={11} />
                {pinnedMemory ? "Pinned" : "Pin"}
              </button>
            )}
            {!inThread && onDiverge && (
              <button
                type="button"
                className="ai-act-btn"
                title="Fork this session up to this message into a new personal session"
                onClick={() => onDiverge(message)}
              >
                <GitBranch size={11} />
                Diverge from here
              </button>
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
const ROW_GAP_PX = 14;

function estimateRowHeight(m: Message): number {
  if (m.kind === "event") return 42;
  if (m.kind === "task") return 66;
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
  scrollToMessage: (messageId: string) => void;
  scrollToBottom: (force?: boolean) => void;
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
  modelsCatalog?: ModelsCatalog;
  pinnedByMessageId: Map<string, RoomMemory>;
  onNearTop?: () => void;
  onNearBottom?: () => void;
  onInspectCitation: (target: CitationTarget) => void;
  onOpenArtifact: (artifactId: string) => void;
  onOpenThread: (message: Message) => void;
  onOpenTask: (taskId: string) => void;
  onCancelTask: (taskId: string) => void;
  onPin: (message: Message) => void;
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
      modelsCatalog,
      pinnedByMessageId,
      onNearTop,
      onNearBottom,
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
    const pendingFocusRef = useRef<{ id: string; attempts: number } | null>(null);
    const atBottomRef = useRef(true);
    const suppressUntilRef = useRef(0);
    const programmaticRef = useRef(false);
    const programmaticTargetRef = useRef(0);
    const progTimerRef = useRef<number | undefined>(undefined);
    const bottomRafRef = useRef<number | null>(null);
    const rafScrollRef = useRef<number | null>(null);
    const rafMeasureRef = useRef<number | null>(null);
    const callbacksRef = useRef({ onNearTop, onNearBottom });
    callbacksRef.current = { onNearTop, onNearBottom };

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
      (messageId: string) => {
        cancelPendingBottomScroll();
        atBottomRef.current = false;
        pendingFocusRef.current = { id: messageId, attempts: 0 };
        setLayoutTick((t) => t + 1);
      },
      [cancelPendingBottomScroll],
    );

    const scrollToBottom = useCallback(
      (force = false) => {
        const feedEl = feedRef.current;
        if (!feedEl) return;
        const dist = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
        if (force || dist < 160) {
          cancelPendingBottomScroll();
          atBottomRef.current = true;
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

    useImperativeHandle(
      ref,
      () => ({ captureAnchor, scrollToMessage, scrollToBottom }),
      [captureAnchor, scrollToMessage, scrollToBottom],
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

    const listTopInFeed = useCallback(() => {
      const feedEl = feedRef.current;
      const stackEl = stackRef.current;
      if (!feedEl || !stackEl) return 0;
      return stackEl.getBoundingClientRect().top - feedEl.getBoundingClientRect().top + feedEl.scrollTop;
    }, [feedRef]);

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
          atBottomRef.current = distFromBottom < 80;
          const visible = findVisibleAnchor();
          if (visible) anchorRef.current = visible;
        }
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
          const centeredTop = Math.max(
            0,
            elTopInFeed - Math.max(40, (feedEl.clientHeight - elRect.height) / 2),
          );
          setScrollTopProgrammatic(centeredTop, 350);
          const finalRect = targetEl.getBoundingClientRect();
          anchorRef.current = {
            id: focus.id,
            offsetFromTop: finalRect.top - feedEl.getBoundingClientRect().top,
          };
          pendingFocusRef.current = null;
        } else if (focus.attempts < 2 && virtualized && offsets) {
          const idx = messages.findIndex((m) => m.message_id === focus.id);
          if (idx >= 0) {
            const approxTop = Math.max(
              0,
              listTopInFeed() + offsets[idx]! - feedEl.clientHeight * 0.4,
            );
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

        {visibleMessages.map((m) => {
          const isHighlighted = highlightedMessageId === m.message_id;
          return (
            <div
              key={m.message_id}
              ref={registerSlot(m.message_id)}
              data-message-id={m.message_id}
              data-highlighted={isHighlighted ? "true" : undefined}
              style={{ paddingBottom: ROW_GAP_PX, minWidth: 0 }}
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
