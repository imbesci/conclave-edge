import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export function AdminToggleChip({
  selected = false,
  blocked = false,
  disabled = false,
  role,
  ariaSelected,
  ariaPressed,
  onClick,
  children,
}: {
  selected?: boolean;
  blocked?: boolean;
  disabled?: boolean;
  role?: "tab";
  ariaSelected?: boolean;
  ariaPressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-selected={ariaSelected}
      aria-pressed={ariaPressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1 text-[12px] font-medium text-[var(--soft)] transition-all duration-110 hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:cursor-default disabled:opacity-50",
        selected &&
          "border-[var(--accent-line)] bg-[var(--accent-bg)] font-semibold text-[var(--accent-ink)]",
        blocked && "border-[var(--alert-line)] bg-[var(--alert-bg)] font-semibold text-[var(--alert-ink)]",
      )}
    >
      {children}
    </button>
  );
}
