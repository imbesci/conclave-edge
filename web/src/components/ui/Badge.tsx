import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";

export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-px text-[11px] font-medium tracking-[-0.01em] transition-colors",
  {
    variants: {
      variant: {
        default: "border-border bg-secondary text-foreground",
        secondary: "border-border bg-secondary text-muted-foreground",
        outline: "border-border bg-transparent text-muted-foreground",
        accent: "border-[var(--tactile-ice)]/30 bg-[var(--tactile-ice-soft)] text-[var(--tactile-ice)]",
        success: "border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok-ink)]",
        warning: "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
        destructive: "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> &
  VariantProps<typeof badgeVariants> & {
    live?: boolean;
  };

export function Badge({ className, variant, live = false, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props}>
      {live && (
        <span
          className="relative inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-current"
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}
