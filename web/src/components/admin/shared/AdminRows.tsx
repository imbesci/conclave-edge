import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export const AdminSubRow = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div
    className={cn(
      "flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-[11px] py-2",
      className,
    )}
  >
    {children}
  </div>
);

export const AdminSectionHead = ({
  icon,
  title,
  right,
}: {
  icon?: ReactNode;
  title: ReactNode;
  right?: ReactNode;
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    <h2 className="m-0 flex items-center gap-[7px] text-[15px] font-semibold tracking-[-0.01em]">
      {icon}
      {title}
    </h2>
    {right}
  </div>
);
export const AdminShowMore = ({ remaining, onMore }: { remaining: number; onMore: () => void }) =>
  remaining > 0 ? (
    <div className="flex justify-center pt-1">
      <Button variant="outline" size="sm" onClick={onMore}>
        Show more ({remaining} remaining)
      </Button>
    </div>
  ) : null;
