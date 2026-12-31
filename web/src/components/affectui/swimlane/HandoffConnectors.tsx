import type { ComputedConnector } from "./swimlane-types";

type HandoffConnectorsProps = {
  clipId: string;
  canvasWidth: number;
  playheadX: number;
  connectors: ComputedConnector[];
  lanesBodyHeight: number;
};

export function HandoffConnectors({
  clipId,
  canvasWidth,
  playheadX,
  connectors,
  lanesBodyHeight,
}: HandoffConnectorsProps) {
  return (
    <svg
      aria-hidden="true"
      width={canvasWidth}
      height={lanesBodyHeight}
      className="pointer-events-none absolute inset-0 z-[5] overflow-visible"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width={Math.max(0, playheadX)} height={lanesBodyHeight} />
        </clipPath>
      </defs>

      <g>
        {connectors.map((c) => (
          <path
            key={`base-path-${c.key}`}
            d={c.path}
            fill="none"
            stroke={c.statusOverride === "error" ? "var(--asc-connector-error)" : "var(--asc-connector-base)"}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>

      <g clipPath={`url(#${clipId})`}>
        {connectors.map((c) => {
          if (c.statusOverride === "pending" || c.statusOverride === "error") {
            return null;
          }
          return (
            <path
              key={`active-path-${c.key}`}
              d={c.path}
              fill="none"
              stroke="var(--asc-connector-active)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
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
            <path
              key={`override-path-${c.key}`}
              d={c.path}
              fill="none"
              stroke="var(--asc-connector-active)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}
      </g>
    </svg>
  );
}
