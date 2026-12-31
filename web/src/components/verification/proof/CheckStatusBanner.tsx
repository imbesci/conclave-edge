import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { AlertCircle, AlertTriangle, RotateCcw } from "lucide-react";
import type { CheckStatusBannerProps } from "./proof-types";

export function CheckStatusBanner({ state, actions }: CheckStatusBannerProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-[11px] py-[9px] text-[12px]",
        state.status === "failed"
          ? "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]"
          : "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
      )}
      role="status"
    >
      <div className="inline-flex items-center gap-1.5">
        {state.status === "failed" ? <AlertCircle size={13} /> : <AlertTriangle size={13} />}
        <span>
          {state.status === "failed"
            ? state.error || "Couldn't finish checking"
            : "Answer changed since last check"}
        </span>
      </div>
      {state.can_check && (
        <Button
          size="sm"
          variant="outline"
          disabled={actions.startingCheck}
          onClick={() => void actions.handleCheckNow()}
        >
          <RotateCcw size={11} />
          {state.status === "failed" ? "Try again" : "Check again"}
        </Button>
      )}
    </div>
  );
}
