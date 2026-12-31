import { cn } from "@/lib/utils";
import { avatarClassFor, initials } from "@/lib/format/avatars";

export function Avatar({ pid, name, className }: { pid: string; name?: string; className?: string }) {
  return (
    <span className={cn(avatarClassFor(pid), className)} aria-hidden="true">
      {initials(name ?? pid)}
    </span>
  );
}
