import { cn } from "@/lib/utils";
import type { InputHTMLAttributes } from "react";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "flex h-8 w-full rounded-[6px] border border-border bg-background px-2.5 py-1 text-[13px] text-foreground transition-colors placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:border-foreground disabled:cursor-not-allowed disabled:opacity-45",
        className,
      )}
      {...props}
    />
  );
}
