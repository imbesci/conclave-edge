import type { ComputedConnector } from "./swimlane-types";

type ActiveConnectorsProps = {
  clipId: string;
  canvasWidth: number;
  playheadX: number;
  connectors: ComputedConnector[];
  lanesBodyHeight: number;
};

export function ActiveConnectors({
  clipId,
  canvasWidth,
  playheadX,
  connectors,
  lanesBodyHeight,
}: ActiveConnectorsProps) {
  return (
    <svg
      aria-hidden="true"
      width={canvasWidth}
      height={lanesBodyHeight}
      className="pointer-events-none absolute inset-0 z-[9] overflow-visible"
    >
      <defs>
        <clipPath id={`${clipId}-dots`}>
          <rect x="0" y="0" width={Math.max(0, playheadX)} height={lanesBodyHeight} />
        </clipPath>
      </defs>

      <g>
        {connectors.map((c) => (
          <circle
            key={`base-dot-${c.key}`}
            cx={c.anchorX}
            cy={c.anchorY}
            r="3.25"
            fill="var(--asc-active-surface)"
            stroke={c.statusOverride === "error" ? "var(--asc-connector-error)" : "var(--asc-connector-base)"}
            strokeWidth="1.5"
          />
        ))}
      </g>

      <g clipPath={`url(#${clipId}-dots)`}>
        {connectors.map((c) => {
          if (c.statusOverride === "pending" || c.statusOverride === "error") {
            return null;
          }
          return (
            <circle
              key={`active-dot-${c.key}`}
              cx={c.anchorX}
              cy={c.anchorY}
              r="3.25"
              fill="var(--asc-active-surface)"
              stroke="var(--asc-connector-active)"
              strokeWidth="1.5"
            />
          );
        })}
      </g>

      <g>
        {connectors.map((c) => {
          if (c.statusOverride !== "done" && c.statusOverride !== "active") {
            return null;
          }
          return (
            <circle
              key={`override-dot-${c.key}`}
              cx={c.anchorX}
              cy={c.anchorY}
              r="3.25"
              fill="var(--asc-active-surface)"
              stroke="var(--asc-connector-active)"
              strokeWidth="1.5"
            />
          );
        })}
      </g>
    </svg>
  );
}
