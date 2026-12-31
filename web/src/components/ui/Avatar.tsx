import { cn } from "@/lib/utils";
import { initials } from "@/lib/format/avatars";

export function Avatar({ pid, name, className }: { pid: string; name?: string; className?: string }) {
  return (
    <span
      className={cn(
        "av size-7 shrink-0 rounded-full border border-[var(--line-strong)] !bg-secondary font-mono text-[11px] font-medium tracking-tight !text-foreground select-none",
        className,
      )}
      aria-hidden="true"
    >
      {initials(name ?? pid)}
    </span>
  );
}
