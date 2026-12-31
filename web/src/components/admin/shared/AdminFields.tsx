import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export const AdminFieldset = ({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-2.5 rounded-[9px] border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-subtle)_55%,var(--card))] px-[13px] py-[11px]">
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11.5px] font-semibold text-[var(--muted-text)]">{title}</span>
      {action}
    </div>
    {children}
  </div>
);

export const AdminField = ({
  label,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <label className={cn("form-field", className)}>
    <span className="lbl">{label}</span>
    {children}
    {hint && <span className="lbl">{hint}</span>}
  </label>
);
export const AdminDetailsBox = ({ summary, children }: { summary: ReactNode; children: ReactNode }) => (
  <details className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-[13px] py-[9px] text-[12.5px]">
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 font-medium text-[var(--soft)] [&::-webkit-details-marker]:hidden">
      {summary}
    </summary>
    {children}
  </details>
);
