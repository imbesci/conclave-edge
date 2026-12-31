import { Button } from "@/components/ui/Button";
import { Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";

export function ConfirmDeleteAction({
  onConfirm,
  busy = false,
  ariaLabel = "Delete",
  confirmLabel = "Confirm delete",
  renderIdle,
}: {
  onConfirm: () => Promise<void> | void;
  busy?: boolean;
  ariaLabel?: string;
  confirmLabel?: string;
  renderIdle?: (arm: () => void) => ReactNode;
}) {
  const [armed, setArmed] = useState(false);
  if (armed) {
    return (
      <>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy}
          onClick={async () => {
            await onConfirm();
            setArmed(false);
          }}
        >
          {confirmLabel}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setArmed(false)}>
          Cancel
        </Button>
      </>
    );
  }
  if (renderIdle) return <>{renderIdle(() => setArmed(true))}</>;
  return (
    <Button size="sm" variant="ghost" aria-label={ariaLabel} onClick={() => setArmed(true)}>
      <Trash2 size={12} />
    </Button>
  );
}
