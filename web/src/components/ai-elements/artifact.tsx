import { XIcon } from "lucide-react";
import type { ComponentProps, HTMLAttributes } from "react";

import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

export const Artifact = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col overflow-hidden rounded-[8px] border border-border bg-card transition-colors",
      className,
    )}
    {...props}
  />
);

export const ArtifactHeader = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex items-center justify-between border-b border-border bg-[var(--surface-subtle)] px-3.5 py-2.5",
      className,
    )}
    {...props}
  />
);

export const ArtifactClose = ({
  className,
  children,
  size = "sm",
  variant = "ghost",
  ...props
}: ComponentProps<typeof Button>) => (
  <Button
    className={cn("size-7 p-0 text-muted-foreground hover:text-foreground", className)}
    size={size}
    type="button"
    variant={variant}
    {...props}
  >
    {children ?? <XIcon className="size-3.5" />}
    <span className="sr-only">Close</span>
  </Button>
);

export const ArtifactTitle = ({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) => (
  <p
    className={cn("m-0 text-[13.5px] font-medium tracking-[-0.015em] text-foreground", className)}
    {...props}
  />
);

export const ArtifactDescription = ({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) => (
  <p className={cn("m-0 text-[12.5px] leading-relaxed text-muted-foreground", className)} {...props} />
);

export const ArtifactContent = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex-1 p-3.5", className)} {...props} />
);
