import type { ReactNode } from "react";

export function AdminCardHeader({
  title,
  badges,
  subtitle,
  actions,
}: {
  title: ReactNode;
  badges?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2.5 max-[640px]:[&>*]:flex-[1_1_100%]">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-[7px]">
          <span className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text)]">{title}</span>
          {badges}
        </div>
        {subtitle && <div className="lbl mt-1">{subtitle}</div>}
      </div>
      {actions && <div className="flex max-w-full flex-none flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  );
}
