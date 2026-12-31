import { cn } from "@/lib/utils";

export function PriorityBarsIcon({
  level = 4,
  color,
  size = 15,
  className,
}: {
  level?: 0 | 1 | 2 | 3 | 4;
  color?: string;
  size?: number;
  className?: string;
}) {
  const heights = [4.2, 6.8, 9.6, 12.6];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      style={color ? { color } : undefined}
    >
      {heights.map((h, i) => (
        <rect
          key={i}
          x={1.5 + i * 3.55}
          y={14.5 - h}
          width="2.35"
          height={h}
          rx="0.9"
          fill="currentColor"
          opacity={i < level ? 1 : 0.22}
        />
      ))}
    </svg>
  );
}
