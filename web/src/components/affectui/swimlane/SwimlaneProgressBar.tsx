import { cn } from "@/lib/utils";
import { clampValue } from "./logic/clamp-value";
import type { SwimlaneProgressVariant, SwimlaneTone } from "./swimlane-types";

export function SwimlaneProgressBar({
  value,
  variant = "spectrum",
  tone = "blue",
  label = "Progress",
  className,
}: {
  value: number;
  variant?: SwimlaneProgressVariant;
  tone?: SwimlaneTone;
  label?: string;
  className?: string;
}) {
  const pct = clampValue(value, 0, 100);
  const rightInset = Math.max(0, 100 - pct);

  const background =
    variant === "spectrum"
      ? "linear-gradient(90deg, #e5483d 0%, #f58220 34%, #eab308 66%, #34c759 100%)"
      : variant === "tone"
        ? "var(--asc-tone-tile-ink)"
        : "var(--brand-accent, #2563eb)";

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      data-testid="swimlane-progress-bar"
      data-tone={tone}
      className={cn(
        "ui-asc-progress-track relative h-[6.5px] w-[76px] shrink-0 overflow-hidden rounded-full",
        className,
      )}
      style={{ backgroundColor: "var(--asc-track)" }}
    >
      <div
        className="absolute inset-0 rounded-full"
        style={{
          background,
          clipPath: `inset(0 ${rightInset}% 0 0 round 9999px)`,
        }}
      />
    </div>
  );
}
