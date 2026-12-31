import { cn } from "@/lib/utils";

export function SwimlaneHexEmblem({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M9.15 2.08a1.7 1.7 0 0 1 1.7 0l5.45 3.15c.53.3.85.86.85 1.47v6.3c0 .61-.32 1.17-.85 1.47l-5.45 3.15a1.7 1.7 0 0 1-1.7 0L3.7 14.47a1.7 1.7 0 0 1-.85-1.47V6.7c0-.61.32-1.17.85-1.47l5.45-3.15ZM10 7.45a2.55 2.55 0 1 0 0 5.1 2.55 2.55 0 0 0 0-5.1Z"
        fill="currentColor"
      />
    </svg>
  );
}
