import { cn } from "@/lib/utils";

export function ConclaveMark({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" opacity="0.38" />
      <path d="M9 12h6M12 9v6" strokeLinecap="round" />
    </svg>
  );
}
