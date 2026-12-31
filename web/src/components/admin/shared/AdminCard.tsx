import { cn } from "@/lib/utils";
import type { HTMLAttributes } from "react";

export function AdminCard({
  as: Tag = "article",
  paused = false,
  danger = false,
  className,
  children,
  ...rest
}: { as?: "article" | "section" | "div"; paused?: boolean; danger?: boolean } & HTMLAttributes<HTMLElement>) {
  return (
    <Tag
      className={cn(
        "policy-card relative flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)] transition-[border-color,opacity] duration-120 hover:border-[var(--line-strong)]",
        paused &&
          "is-paused bg-[color-mix(in_srgb,var(--card)_92%,var(--surface-subtle))] opacity-[0.78] hover:opacity-100",
        danger && "border-[var(--alert-line)] bg-[var(--alert-bg)]",
        className,
      )}
      {...rest}
    >
      {children}
    </Tag>
  );
}
