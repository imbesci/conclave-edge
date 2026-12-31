import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Button } from "./Button";

const TONE_CLS = {
  info: "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--accent-ink)]",
  warn: "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
  danger: "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]",
  success: "border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok-ink)]",
} as const;

export type BannerTone = keyof typeof TONE_CLS;

export function Banner({
  tone = "info",
  role,
  icon = true,
  action,
  onDismiss,
  testId,
  className,
  children,
}: {
  tone?: BannerTone;
  role?: "alert" | "status";
  icon?: boolean | ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  testId?: string;
  className?: string;
  children: ReactNode;
}) {
  const resolvedRole = role ?? (tone === "danger" ? "alert" : "status");
  const iconNode =
    icon === false ? null : icon === true ? (
      tone === "success" ? (
        <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
      ) : tone === "info" ? (
        <Info size={15} className="mt-0.5 shrink-0" />
      ) : (
        <AlertTriangle size={15} className="mt-0.5 shrink-0" />
      )
    ) : (
      icon
    );

  return (
    <div
      role={resolvedRole}
      data-testid={testId}
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-[8px] border px-3.5 py-2.5 text-[13px] leading-relaxed [overflow-wrap:anywhere]",
        TONE_CLS[tone],
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {iconNode}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      {(action || onDismiss) && (
        <div className="flex shrink-0 items-center gap-1.5">
          {action}
          {onDismiss && (
            <Button
              size="icon"
              variant="ghost"
              className="size-7 text-current"
              aria-label="Dismiss"
              onClick={onDismiss}
            >
              <X size={14} />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
