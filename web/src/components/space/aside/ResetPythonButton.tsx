import { Check, Loader2, RotateCcw } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "../../ui/Button";

type ResetPythonButtonProps = {
  spaceId: string;
  threadRootId?: string | null;
  compact?: boolean;
  onReset?: () => void;
};

type ResetPythonConfirmProps = {
  compact: boolean;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  confirming: boolean;
  setConfirming: Dispatch<SetStateAction<boolean>>;
  busy: boolean;
  done: boolean;
  setDone: Dispatch<SetStateAction<boolean>>;
  confirmReset: () => Promise<void>;
};

function ResetPythonConfirm({
  compact,
  error,
  setError,
  confirming,
  setConfirming,
  busy,
  done,
  setDone,
  confirmReset,
}: ResetPythonConfirmProps) {
  return (
    <div
      className={cn("py-reset-wrap", compact && "is-compact")}
      data-testid="conclave-reset-python"
      onKeyDown={(e) => {
        if (e.key === "Escape" && confirming && !busy) {
          e.stopPropagation();
          setConfirming(false);
          setError(null);
        }
      }}
    >
      {confirming ? (
        <div className="py-reset-confirm" role="group" aria-label="Confirm fresh Python session">
          <span className="py-reset-confirm-text">
            Clear Python variables and working files for this conversation?
          </span>
          <span className="py-reset-confirm-actions">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void confirmReset()}
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
              {busy ? "Clearing…" : "Start fresh"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </span>
        </div>
      ) : (
        <div className="py-reset-row">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setError(null);
              setDone(false);
              setConfirming(true);
            }}
          >
            <RotateCcw size={12} />
            Start fresh Python
          </Button>
          {done && (
            <span className="py-reset-done" role="status">
              <Check size={12} />
              Started fresh
            </span>
          )}
        </div>
      )}
      {error && (
        <div className="py-reset-err" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function ResetPythonButton({
  spaceId,
  threadRootId,
  compact = false,
  onReset,
}: ResetPythonButtonProps) {
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (!spaceId) return null;
  const confirmReset = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.resetPythonSession(spaceId, threadRootId ?? null);
      setConfirming(false);
      setDone(true);
      toast.success("Python started fresh. Next step will begin clean.");
      onReset?.();
      window.setTimeout(() => setDone(false), 4000);
    } catch (err) {
      const msg = (err as Error).message || "Could not start a fresh Python session.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ResetPythonConfirm
      compact={compact}
      error={error}
      setError={setError}
      confirming={confirming}
      setConfirming={setConfirming}
      busy={busy}
      done={done}
      setDone={setDone}
      confirmReset={confirmReset}
    />
  );
}
