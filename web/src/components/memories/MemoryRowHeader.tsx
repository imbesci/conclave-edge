import type { GovernedMemory } from "@/lib/memories/memory-types";

type MemoryRowHeaderProps = { m: GovernedMemory; derived: boolean; clippedBody: string };

export function MemoryRowHeader({ m, derived, clippedBody }: MemoryRowHeaderProps) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 12,
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        {derived ? (
          <div
            style={{
              fontSize: 13.5,
              fontWeight: 550,
              lineHeight: 1.48,
              color: "var(--text)",
              overflowWrap: "anywhere",
            }}
          >
            {clippedBody}
          </div>
        ) : (
          <>
            <div
              style={{
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1.38,
                color: "var(--text)",
                overflowWrap: "anywhere",
              }}
            >
              {m.title}
            </div>
            <div
              style={{
                marginTop: 4,
                fontSize: 12.5,
                lineHeight: 1.5,
                color: "var(--muted-text)",
                overflowWrap: "anywhere",
              }}
            >
              {clippedBody}
            </div>
          </>
        )}
      </div>
      <span
        className="lbl"
        style={{
          whiteSpace: "nowrap",
          fontVariantNumeric: "tabular-nums",
          padding: "2px 7px",
          borderRadius: 999,
          background: "var(--surface-subtle)",
          border: "1px solid var(--line)",
          flexShrink: 0,
        }}
      >
        Used {m.hit_count}×
      </span>
    </div>
  );
}
