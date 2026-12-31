import { ApiError } from "@/lib/http/request";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type CalculatorPromotionDetail } from "@/lib/calculators/library-types";
import { type Dispatch, type SetStateAction, useState, useEffect } from "react";
import { toast } from "sonner";

type UsePromotionDecisionOptions = {
  requestId: string;
  onClose: () => void;
  onDecided: (() => void) | undefined;
  detail: CalculatorPromotionDetail | null;
  setDetail: Dispatch<SetStateAction<CalculatorPromotionDetail | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
};
type UseDecisionFormOptions = {
  requestId: string;
  onClose: () => void;
  onDecided: (() => void) | undefined;
  detail: CalculatorPromotionDetail | null;
  setDetail: Dispatch<SetStateAction<CalculatorPromotionDetail | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
};

function useDecisionForm({
  requestId,
  onClose,
  onDecided,
  detail,
  setDetail,
  setLoading,
}: UseDecisionFormOptions) {
  const [error, setError] = useState<string | null>(null);
  const [reviewedConfirmed, setReviewedConfirmed] = useState(false);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setReviewedConfirmed(false);
    void calculatorLibraryApi
      .getPromotion(requestId)
      .then((d) => {
        if (alive) setDetail(d);
      })
      .catch((err) => {
        if (alive) setError((err as Error).message || "Could not load promotion request.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [requestId]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const decide = async (allow: boolean) => {
    if (!detail || busy) return;
    if (allow && !reviewedConfirmed) {
      return void toast.error(
        "Please confirm you have reviewed the full calculator snapshot before approving.",
      );
    }
    setBusy(true);
    try {
      const res = await calculatorLibraryApi.decidePromotion(
        detail.request_id,
        allow,
        reason,
        allow ? detail.document_sha256 : undefined,
      );
      toast.success(
        !allow
          ? `Declined calculator promotion "${detail.title}"`
          : res.applied
            ? `Approved and published "${detail.title}" to ${detail.target_scope_label}`
            : `Stage approved — advanced "${detail.title}" to next approver`,
      );
      onDecided?.();
      onClose();
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision.");
      if (err instanceof ApiError && (err.status === 403 || err.status === 409)) {
        onDecided?.();
        void calculatorLibraryApi
          .getPromotion(detail.request_id)
          .then((d) => setDetail(d))
          .catch(() => onClose());
      }
    } finally {
      setBusy(false);
    }
  };
  return { error, reviewedConfirmed, setReviewedConfirmed, reason, setReason, busy, decide };
}

export function usePromotionDecision({
  requestId,
  onClose,
  onDecided,
  detail,
  setDetail,
  setLoading,
}: UsePromotionDecisionOptions) {
  const { error, reviewedConfirmed, setReviewedConfirmed, reason, setReason, busy, decide } = useDecisionForm(
    { requestId, onClose, onDecided, detail, setDetail, setLoading },
  );
  const snap = detail?.document_snapshot ?? null;
  const diff = detail?.diff;
  const hasAnyDiff = Boolean(
    diff &&
    !diff.is_new &&
    (diff.formulas_changed.length ||
      diff.formulas_added.length ||
      diff.formulas_removed.length ||
      diff.inputs_added.length ||
      diff.inputs_removed.length ||
      diff.inputs_changed.length ||
      diff.outputs_added.length ||
      diff.outputs_removed.length ||
      (diff.outputs_changed?.length ?? 0) ||
      diff.tables_changed.length ||
      (diff.cases_changed?.length ?? 0) ||
      diff.periods_changed ||
      (diff.metadata_changed?.length ?? 0)),
  );
  return {
    error,
    reviewedConfirmed,
    setReviewedConfirmed,
    reason,
    setReason,
    busy,
    decide,
    snap,
    diff,
    hasAnyDiff,
  };
}
