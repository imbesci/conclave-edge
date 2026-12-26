import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/utils";

export type SpinnerProps = Omit<ComponentPropsWithRef<"svg">, "children" | "width" | "height" | "viewBox"> & {
  size?: number;
  label?: string;
};

export function Spinner({ size = 14, label, className, ...rest }: SpinnerProps) {
  return (
    <svg
      {...rest}
      className={cn("ui-spn inline-block shrink-0 align-middle animate-spin", className)}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
    >
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
      <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
