import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

export function ShimmerText({
  children,
  active = true,
  className,
}: {
  children: ReactNode;
  active?: boolean;
  className?: string;
}) {
  return <span className={cn(active && "ui-ts-shimmer", className)}>{children}</span>;
}
