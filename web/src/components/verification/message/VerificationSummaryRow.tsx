import { InMenu, MenuItem } from "@/components/ui/Menu";
import { cn } from "@/lib/utils";
import type { AnswerVerification, CitationReport, DeskApproval } from "@/lib/verification/verification-types";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  ShieldCheck,
  Flag,
  Stamp,
} from "lucide-react";
import type { ProofInspectorApi } from "../proof/ProofContext";
import { useVerificationActions } from "../shared/verification-shared";
import { DeskSignoffPill } from "../shared/DeskSignoffPill";
import { scoreLabel } from "../shared/verification-shared-helpers";
import { VERIF_TRIGGER_BASE } from "../shared/verification-shared-constants";
import { ShimmerText } from "@/components/affectui/thinking-state/ShimmerText";
import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";

export const TRIGGER_OK =
  "border-[color-mix(in_srgb,var(--ok-line)_65%,var(--line))] bg-[color-mix(in_srgb,var(--ok-bg)_75%,transparent)] text-[var(--ok-ink)]";
export const TRIGGER_WARN = "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]";
export const TRIGGER_ERR = "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]";
export const TRIGGER_SUBTLE =
  "border-transparent bg-[color-mix(in_srgb,var(--surface-subtle)_70%,transparent)] text-[var(--muted-text)]";
export const TRIGGER_ACTIVE =
  "border-[var(--brand-accent)] shadow-[0_0_0_2px_color-mix(in_srgb,var(--brand-accent)_28%,transparent)]";
type VerifiedSummaryButtonProps = {
  inspector: ProofInspectorApi | null;
  state: AnswerVerification;
  panelOpen: boolean;
  openInspectorOrToggle: (focusClaimN?: number | null) => Promise<void>;
  allPassed: boolean;
  inspectorOpenForThis: boolean;
};
export function VerifiedSummaryButton({
  inspector,
  state,
  panelOpen,
  openInspectorOrToggle,
  allPassed,
  inspectorOpenForThis,
}: VerifiedSummaryButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        VERIF_TRIGGER_BASE,
        allPassed ? TRIGGER_OK : TRIGGER_WARN,
        inspectorOpenForThis && TRIGGER_ACTIVE,
      )}
      aria-expanded={inspector ? inspectorOpenForThis : panelOpen}
      onClick={() => void openInspectorOrToggle()}
    >
      {allPassed ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
      <span>{scoreLabel(state.passed, state.total)}</span>
      {!inspector && (panelOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />)}
    </button>
  );
}
type UncheckedNoticeProps = {
  state: AnswerVerification;
  actions: ReturnType<typeof useVerificationActions>;
  isFailed: boolean;
};
export function UncheckedNotice({ state, actions, isFailed }: UncheckedNoticeProps) {
  return (
    <>
      <span className={cn(VERIF_TRIGGER_BASE, isFailed ? TRIGGER_ERR : TRIGGER_WARN)} role="status">
        {isFailed ? <AlertCircle size={12} /> : <AlertTriangle size={12} />}
        <span>
          {isFailed ? state.error || "Couldn't finish checking" : "Answer changed since last check"}
        </span>
      </span>
      {state.can_check && (
        <button
          type="button"
          className="verif-quiet-btn"
          disabled={actions.startingCheck}
          onClick={() => void actions.handleCheckNow()}
        >
          <RotateCcw size={11} />
          {actions.startingCheck ? "Starting…" : isFailed ? "Try again" : "Check again"}
        </button>
      )}
    </>
  );
}
type CheckAnswerButtonProps = { actions: ReturnType<typeof useVerificationActions>; hasSources: boolean };
export function CheckAnswerButton({ actions, hasSources }: CheckAnswerButtonProps) {
  return (
    <>
      <button
        type="button"
        className={cn(VERIF_TRIGGER_BASE, TRIGGER_SUBTLE)}
        disabled={actions.startingCheck}
        title={
          hasSources
            ? "Check figures, dates, and quotes against cited sources"
            : "No sources were read — verify figures independently or run a check"
        }
        onClick={() => void actions.handleCheckNow()}
      >
        <ShieldCheck size={12} />
        <span>{actions.startingCheck ? "Verifying…" : hasSources ? "Verify" : "No sources · Verify"}</span>
      </button>
      <InMenu>
        <MenuItem
          icon={<ShieldCheck size={14} />}
          title="Check every figure against its source"
          disabled={actions.startingCheck}
          onClick={() => void actions.handleCheckNow()}
        >
          {actions.startingCheck ? "Starting…" : "Check this answer"}
        </MenuItem>
      </InMenu>
    </>
  );
}
type VerificationSummaryRowProps = {
  inspector: ProofInspectorApi | null;
  state: AnswerVerification;
  panelOpen: boolean;
  actions: ReturnType<typeof useVerificationActions>;
  hasCheckedClaims: boolean;
  isWorking: boolean;
  isFailed: boolean;
  isStale: boolean;
  canManualCheck: boolean;
  approvals: DeskApproval[];
  reports: CitationReport[];
  canSignOff: boolean;
  nothingToCheck: boolean;
  hasSources: boolean;
  pendingCount: number;
  openInspectorOrToggle: (focusClaimN?: number | null) => Promise<void>;
  allPassed: boolean;
  inspectorOpenForThis: boolean;
};
export function VerificationSummaryRow({
  inspector,
  state,
  panelOpen,
  actions,
  hasCheckedClaims,
  isWorking,
  isFailed,
  isStale,
  canManualCheck,
  approvals,
  reports,
  canSignOff,
  nothingToCheck,
  hasSources,
  pendingCount,
  openInspectorOrToggle,
  allPassed,
  inspectorOpenForThis,
}: VerificationSummaryRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12px] text-[var(--muted-text)]">
      {hasCheckedClaims && (
        <VerifiedSummaryButton
          inspector={inspector}
          state={state}
          panelOpen={panelOpen}
          openInspectorOrToggle={openInspectorOrToggle}
          allPassed={allPassed}
          inspectorOpenForThis={inspectorOpenForThis}
        />
      )}

      {nothingToCheck && (
        <span className="lbl" role="status">
          No verifiable figures in this answer.
        </span>
      )}

      {isWorking && (
        <button
          type="button"
          className={cn(VERIF_TRIGGER_BASE, inspectorOpenForThis && TRIGGER_ACTIVE)}
          aria-expanded={inspector ? inspectorOpenForThis : panelOpen}
          onClick={() => void openInspectorOrToggle()}
        >
          <MatrixLoader size={12} active />
          <ShimmerText active>
            {state.total > 0 && pendingCount > 0
              ? `${state.passed} verified · checking ${pendingCount} more…`
              : "Checking claims against sources…"}
          </ShimmerText>
        </button>
      )}

      {(isFailed || isStale) && <UncheckedNotice state={state} actions={actions} isFailed={isFailed} />}

      {canManualCheck && <CheckAnswerButton actions={actions} hasSources={hasSources} />}

      {approvals.length > 0 && (
        <DeskSignoffPill
          approvals={approvals}
          expanded={inspector ? inspectorOpenForThis : actions.approvalsExpanded}
          onClick={() => {
            if (inspector) void openInspectorOrToggle();
            else actions.setApprovalsExpanded((o) => !o);
          }}
        />
      )}

      {canSignOff && (
        <InMenu>
          <MenuItem
            icon={<Stamp size={14} />}
            onClick={() => {
              if (inspector) void openInspectorOrToggle();
              else actions.setApproveOpen((o) => !o);
            }}
          >
            Desk-approve
          </MenuItem>
        </InMenu>
      )}

      {reports.length > 0 && (
        <button
          type="button"
          className="verif-quiet-btn text-[var(--warn-ink)]"
          onClick={() => void openInspectorOrToggle()}
        >
          <Flag size={11} />
          {reports.length} citation{reports.length === 1 ? "" : "s"} reported
        </button>
      )}
    </div>
  );
}
