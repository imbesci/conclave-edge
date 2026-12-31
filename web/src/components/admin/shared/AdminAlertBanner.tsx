import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

const ALERT_TONE = {
  danger: "admin-alert-bar border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]",
  warn: "admin-alert-bar warn-tone border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
  success: "border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok-ink)]",
  info: "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--text)]",
} as const;

export function AdminAlertBanner({
  tone = "danger",
  role,
  action,
  onDismiss,
  className,
  children,
}: {
  tone?: keyof typeof ALERT_TONE;
  role?: "alert" | "status";
  action?: ReactNode;
  onDismiss?: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px]",
        ALERT_TONE[tone],
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {(action || onDismiss) && (
        <div className="flex shrink-0 items-center gap-1.5">
          {action}
          {onDismiss && (
            <Button size="sm" variant="ghost" onClick={onDismiss}>
              Dismiss
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
