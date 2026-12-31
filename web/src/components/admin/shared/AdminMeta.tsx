import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export const AdminMetaGrid = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div
    className={cn(
      "flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px] text-[var(--soft)]",
      className,
    )}
  >
    {children}
  </div>
);

export const AdminMetaItem = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="inline-flex flex-wrap items-center gap-[5px]">
    <span className="text-[12.5px] text-[var(--muted-text)]">{label}</span>
    {children}
  </div>
);
