import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export function ScField({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-[5px]", className)}>
      <label htmlFor={htmlFor} className="text-[12.5px] font-[550] text-[var(--text)]">
        {label}
      </label>
      {children}
      {hint && <span className="lbl text-[11.5px]">{hint}</span>}
    </div>
  );
}
