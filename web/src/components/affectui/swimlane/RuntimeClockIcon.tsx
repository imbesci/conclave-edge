import { cn } from "@/lib/utils";

export function RuntimeClockIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      style={{ color: "var(--asc-clock-ink)" }}
    >
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 4.75V8.2L10.35 9.6" />
    </svg>
  );
}
