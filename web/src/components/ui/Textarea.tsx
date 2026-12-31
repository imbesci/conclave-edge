import { cn } from "@/lib/utils";
import type { TextareaHTMLAttributes } from "react";

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "flex min-h-[76px] w-full rounded-[6px] border border-border bg-background px-3 py-2 text-[13px] leading-relaxed text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:border-foreground disabled:cursor-not-allowed disabled:opacity-45",
        className,
      )}
      {...props}
    />
  );
}
