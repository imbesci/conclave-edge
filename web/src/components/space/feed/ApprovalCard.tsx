import { Spinner } from "@/components/affectui/spinner";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { SendCheckPanel } from "@/components/verification/send-check/SendCheckPanel";
import { type Approval, type ApprovalStage, api } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import { cn } from "@/lib/utils";
import { formatApprovalAction, stageWords } from "@/lib/format/stages";
import { CheckCircle2, Check, X } from "lucide-react";
import { motion } from "motion/react";
import { type Dispatch, Fragment, type SetStateAction, useEffect, useState } from "react";
import { toast } from "sonner";
import { ApprovalPayloadDetails } from "./ApprovalPayloadDetails";
import { ApprovalCardHead } from "./ApprovalCardHead";

function settledWords(a: Approval): string {
  const by = [...(a.stages ?? [])].reverse().find((s) => s.decided_by)?.decided_by;
  if (a.status === "expired") return "This request has expired.";
  if (a.status === "cancelled") return "This request is no longer needed.";
  return `This was already ${a.status}${by ? ` by ${by}` : ""}.`;
}
export function useApprovalDecision(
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
type ConfirmationFieldsProps = {
  confirm: { fields: [string, string][]; text: string; link?: { label: string; href: string } };
};
export function ConfirmationFields({ confirm }: ConfirmationFieldsProps) {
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
export function ApprovalDecisionForm({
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
type ApprovalCardProps = {
  approval: Approval;
  compact?: boolean;
  canDecide?: boolean;
  paused?: boolean;
  onDecided?: (updated: Approval) => void;
};

type WaitingNoticeProps = { compact: boolean; waitsFor: string };

function WaitingNotice({ compact, waitsFor }: WaitingNoticeProps) {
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

type ApprovalSendCheckProps = {
  approval: Approval;
  isPending: boolean;
  setSendCheckBlocked: Dispatch<SetStateAction<boolean>>;
};

function ApprovalSendCheck({ approval, isPending, setSendCheckBlocked }: ApprovalSendCheckProps) {
  return (
    <SendCheckPanel
      kind="approval"
      subjectId={approval.approval_id}
      spaceId={approval.space_id}
      tool={approval.tool}
      isPending={isPending}
      onBlockingChange={setSendCheckBlocked}
    />
  );
}

type ApprovalStageRailProps = { approval: Approval; isPending: boolean; stages: ApprovalStage[] };

function ApprovalStageRail({ approval, isPending, stages }: ApprovalStageRailProps) {
  return (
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
  );
}

type PayloadSectionProps = {
  props: ApprovalCardProps;
  title: string;
  showDecision: boolean;
  approvalDecision: ReturnType<typeof useApprovalDecision>;
  setPreviewOpen: Dispatch<SetStateAction<boolean>>;
  sendCheckBlocked: boolean;
  blockTitle: "Must pass source verification before approving" | undefined;
};

function PayloadSection({
  props,
  title,
  showDecision,
  approvalDecision,
  setPreviewOpen,
  sendCheckBlocked,
  blockTitle,
}: PayloadSectionProps) {
  const { approval, paused = false } = props;
  const { busy, decide } = approvalDecision;
  return (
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
  );
}

export function ApprovalCard(props: ApprovalCardProps) {
  const { approval, compact = false, canDecide = true, paused = false, onDecided } = props;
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
  const [previewOpen, setPreviewOpen] = useState(false);
  const [sendCheckBlocked, setSendCheckBlocked] = useState(false);
  if (approval.summary?.scoped) {
    const waitsFor = approval.summary.waiting_for ? String(approval.summary.waiting_for) : "";
    return <WaitingNotice compact={compact} waitsFor={waitsFor} />;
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

      <ApprovalSendCheck
        approval={approval}
        isPending={isPending}
        setSendCheckBlocked={setSendCheckBlocked}
      />

      {localReason && localStatus && !isPending && (
        <div className="lbl" style={{ marginTop: 6 }}>
          Decision rationale: <em>{localReason}</em>
        </div>
      )}

      {stages.length > 1 && <ApprovalStageRail approval={approval} isPending={isPending} stages={stages} />}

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
        <PayloadSection
          props={props}
          title={title}
          showDecision={showDecision}
          approvalDecision={approvalDecision}
          setPreviewOpen={setPreviewOpen}
          sendCheckBlocked={sendCheckBlocked}
          blockTitle={blockTitle}
        />
      )}
    </motion.div>
  );
}
