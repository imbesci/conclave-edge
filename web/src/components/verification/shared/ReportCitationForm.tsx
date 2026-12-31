import { Button } from "@/components/ui/Button";
import {
  VERIF_INLINE_FORM_CLS,
  VERIF_INLINE_INPUT_CLS,
  VERIF_INLINE_ACTIONS_CLS,
} from "./verification-shared-constants";

export function ReportCitationForm({
  claimN,
  reason,
  submitting,
  onReasonChange,
  onCancel,
  onSubmit,
}: {
  claimN: number;
  reason: string;
  submitting: boolean;
  onReasonChange: (v: string) => void;
  onCancel: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <form className={VERIF_INLINE_FORM_CLS} onSubmit={onSubmit}>
      <input
        className={VERIF_INLINE_INPUT_CLS}
        required
        minLength={3}
        maxLength={1000}
        value={reason}
        onChange={(e) => onReasonChange(e.target.value)}
        placeholder="Say what is wrong with this citation…"
        aria-label={`Reason citation on claim ${claimN} is wrong`}
      />
      <div className={VERIF_INLINE_ACTIONS_CLS}>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="accent" disabled={reason.trim().length < 3 || submitting}>
          {submitting ? "Submitting…" : "Submit report"}
        </Button>
      </div>
    </form>
  );
}
