import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export function SectionCard({
  title,
  right,
  ariaLabel,
  children,
  className,
}: {
  title: string;
  right?: ReactNode;
  ariaLabel?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={ariaLabel}
      className={cn(
        "bg-[var(--card)] border border-[var(--line)] rounded-xl p-4 shadow-[var(--shadow-card)] min-w-0",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <h2 className="m-0 text-sm font-semibold text-[var(--text)]">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function FieldRow({
  label,
  htmlFor,
  action,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  action?: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[5px] min-w-0">
      <div className="flex items-center justify-between gap-2">
        {htmlFor ? (
          <label className="text-[12.5px] font-semibold text-[var(--text)]" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="text-[12.5px] font-semibold text-[var(--text)]">{label}</span>
        )}
        {action}
      </div>
      {children}
      {hint && <div className="text-xs text-[var(--muted-text)]">{hint}</div>}
    </div>
  );
}
