import { Flag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { refreshAnswerVerification, verificationApi } from "@/lib/verification";
import { Button } from "../ui/primitives";
import { VERIF_INLINE_ACTIONS_CLS, VERIF_INLINE_FORM_CLS, VERIF_INLINE_INPUT_CLS } from "./verification-shared";

/** Compact button & inline form to report a bad citation from the CitationDrawer. */
export function ReportCitationAction({
  messageId,
  server,
  objectRef,
  quote,
}: {
  messageId: string;
  server: string;
  objectRef: string;
  quote?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = reason.trim();
    if (clean.length < 3 || busy) return;
    setBusy(true);
    try {
      await verificationApi.reportCitation({
        message_id: messageId,
        reason: clean,
        evidence: {
          server,
          object_ref: objectRef,
          quote: quote ?? "",
        },
      });
      refreshAnswerVerification(messageId);
      setReason("");
      setOpen(false);
      toast.success("Thanks. The wrong source was reported");
    } catch (err) {
      toast.error((err as Error).message || "Could not send the report");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        className="verif-quiet-btn"
        onClick={() => setOpen(true)}
      >
        <Flag size={12} />
        Report a wrong source
      </button>
    );
  }

  return (
    <form className={`${VERIF_INLINE_FORM_CLS} w-full`} onSubmit={(e) => void submit(e)}>
      <label className="lbl" htmlFor="cite-report-reason">
        What is wrong with this source?
      </label>
      <input
        id="cite-report-reason"
        className={VERIF_INLINE_INPUT_CLS}
        required
        minLength={3}
        maxLength={1000}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. Wrong period, different entity, or misquoted number…"
      />
      <div className={VERIF_INLINE_ACTIONS_CLS}>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="accent" disabled={reason.trim().length < 3 || busy}>
          {busy ? "Submitting…" : "Submit report"}
        </Button>
      </div>
    </form>
  );
}
