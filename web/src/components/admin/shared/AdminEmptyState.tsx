import type { ReactNode } from "react";

export function AdminEmptyState({
  icon,
  title,
  description,
  action,
  role,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  role?: "alert" | "status";
}) {
  return (
    <div
      role={role}
      className="flex flex-col items-center gap-2 px-[18px] py-7 text-center text-[var(--muted-text)]"
    >
      {icon}
      <strong className="text-[var(--text)]">{title}</strong>
      {description && <span className="lbl">{description}</span>}
      {action}
    </div>
  );
}
