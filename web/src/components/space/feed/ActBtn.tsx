import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export function ActBtn({
  icon,
  label,
  title,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  title?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cn("ai-act-btn is-icon", active && "is-active")}
      title={title ?? label}
      aria-pressed={active}
      onClick={onClick}
    >
      {icon}
      <span className="sr-only">{label}</span>
    </button>
  );
}
