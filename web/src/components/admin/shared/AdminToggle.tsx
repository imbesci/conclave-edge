import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export function AdminToggle({
  checked,
  onChange,
  disabled,
  label,
  description,
  boxed = false,
  danger = false,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: ReactNode;
  description?: ReactNode;
  boxed?: boolean;
  danger?: boolean;
  className?: string;
}) {
  if (boxed) {
    return (
      <label
        className={cn(
          "flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2.5",
          danger ? "bg-[var(--alert-bg)]" : "bg-[var(--surface-subtle)]",
          disabled ? "cursor-default" : "cursor-pointer",
          className,
        )}
      >
        <input
          type="checkbox"
          className="mt-0.5"
          disabled={disabled}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <div>
          <strong className="block text-[13.5px] font-semibold">{label}</strong>
          {description && <div className="lbl">{description}</div>}
        </div>
      </label>
    );
  }
  return (
    <label className={cn("lbl inline-flex items-center gap-1.5", !disabled && "cursor-pointer", className)}>
      <input
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
