import { cn, avatarClassFor, initials } from "@/lib/utils";

export function Avatar({ pid, name, className }: { pid: string; name?: string; className?: string }) {
  return (
    <span className={cn(avatarClassFor(pid), className)} aria-hidden="true">
      {initials(name ?? pid)}
    </span>
  );
}
