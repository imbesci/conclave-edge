import { cn } from "@/lib/utils";

const MATRIX_CELLS: Array<{ x: number; y: number; delay: number }> = [
  { x: 0.6, y: 0.6, delay: 0.0 },
  { x: 5.4, y: 0.6, delay: 0.16 },
  { x: 10.2, y: 0.6, delay: 0.34 },
  { x: 0.6, y: 5.4, delay: 0.14 },
  { x: 5.4, y: 5.4, delay: 0.3 },
  { x: 10.2, y: 5.4, delay: 0.48 },
  { x: 0.6, y: 10.2, delay: 0.28 },
  { x: 5.4, y: 10.2, delay: 0.44 },
  { x: 10.2, y: 10.2, delay: 0.62 },
];

export function MatrixLoader({
  size = 14,
  active = true,
  className,
}: {
  size?: number;
  active?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 text-[var(--brand-accent,#3b82f6)]", className)}
    >
      {MATRIX_CELLS.map((cell, idx) => (
        <rect
          key={idx}
          x={cell.x}
          y={cell.y}
          width="3.2"
          height="3.2"
          rx="0.85"
          fill="currentColor"
          className={active ? "ui-ts-matrix-cell" : undefined}
          style={active ? { animationDelay: `${cell.delay}s` } : { opacity: 0.55 }}
        />
      ))}
    </svg>
  );
}
