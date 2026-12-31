import { Badge } from "@/components/ui/Badge";
import { memoryScopeMeta } from "@/lib/memories/memory-text";
import { type EligibleMemoriesResponse } from "@/lib/memories/memory-types";
import { ChevronDown } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type PreflightMemoryGroupProps = {
  data: EligibleMemoriesResponse;
  exclusionsOpen: boolean;
  setExclusionsOpen: Dispatch<SetStateAction<boolean>>;
};

export function PreflightMemoryGroup({ data, exclusionsOpen, setExclusionsOpen }: PreflightMemoryGroupProps) {
  return (
    <section
      style={{
        border: "1px solid var(--line)",
        borderRadius: 10,
        background: "var(--card)",
        overflow: "hidden",
      }}
    >
      <button
        type="button"
        onClick={() => setExclusionsOpen((v) => !v)}
        aria-expanded={exclusionsOpen}
        style={{
          width: "100%",
          padding: "11px 14px",
          border: 0,
          background: "transparent",
          color: "var(--muted-text)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          cursor: "pointer",
          fontSize: 12.5,
          fontWeight: 600,
          textAlign: "left",
        }}
      >
        <span>Excluded memories of yours ({data.exclusions.length})</span>
        <ChevronDown
          size={14}
          style={{
            transform: exclusionsOpen ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 140ms ease",
          }}
        />
      </button>
      {exclusionsOpen && (
        <div style={{ borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column" }}>
          {data.exclusions.map((ex, idx) => {
            const sc = memoryScopeMeta(ex.scope);
            return (
              <div
                key={ex.memory_id}
                style={{
                  padding: "10px 14px",
                  borderTop: idx > 0 ? "1px solid var(--line)" : undefined,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                  background: "var(--surface-subtle)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span
                    style={{
                      fontSize: 12.5,
                      fontWeight: 550,
                      color: "var(--text)",
                      overflowWrap: "anywhere",
                    }}
                  >
                    {ex.title}
                  </span>
                  <Badge variant={sc.variant}>{sc.label}</Badge>
                </div>
                <div style={{ fontSize: 12, color: "var(--muted-text)" }}>{ex.reason}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
