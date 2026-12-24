import { CheckCircle2, ShieldCheck } from "lucide-react";

import { cn } from "@/lib/utils";
import { useRoomVerificationSetting } from "@/lib/verification";
import "./verification.css";

/** Compact per-run verification toggle placed next to the send box. */
export function CheckAnswerToggle({
  spaceId,
  checked,
  onChange,
  disabled = false,
}: {
  spaceId?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const { setting } = useRoomVerificationSetting(spaceId);
  const autoOn = setting?.effective === "on" || setting?.effective === "required";

  if (autoOn) {
    return (
      <span
        className="verif-run-toggle is-auto"
        title={
          setting?.effective === "required"
            ? "Every answer in this room is checked, and outgoing items must pass before sending."
            : "Every answer in this room is checked automatically."
        }
      >
        <CheckCircle2 size={12} />
        <span>Auto-checked</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      className={cn("verif-run-toggle", checked && "is-on")}
      aria-pressed={checked}
      disabled={disabled}
      title="Check every figure in this answer against the passages it read"
      onClick={() => onChange(!checked)}
    >
      <ShieldCheck size={12} />
      <span>Check this answer</span>
    </button>
  );
}
