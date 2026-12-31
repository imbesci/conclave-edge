import { type Message, type Approval, api } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import { useState, useRef, useEffect } from "react";
import { ApprovalCard } from "./ApprovalCard";
import { TERMINAL } from "./feed-types";

export function FeedApproval({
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
