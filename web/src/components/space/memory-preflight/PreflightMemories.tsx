import type { EligibleMemoriesResponse } from "@/lib/memories/memory-types";
import { Shield, Sparkles } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { PreflightMemoryGroup } from "./PreflightMemoryGroup";
import { MemoryCard } from "./MemoryCard";

export type PreflightMemoriesProps = {
  onManageMemories: (memoryId?: string) => void;
  data: EligibleMemoriesResponse | null;
  loading: boolean;
  error: string | null;
  exclusionsOpen: boolean;
  setExclusionsOpen: Dispatch<SetStateAction<boolean>>;
};
type PreflightMemoryListProps = {
  onManageMemories: (memoryId?: string) => void;
  data: EligibleMemoriesResponse;
  exclusionsOpen: boolean;
  setExclusionsOpen: Dispatch<SetStateAction<boolean>>;
};

function PreflightMemoryList({
  onManageMemories,
  data,
  exclusionsOpen,
  setExclusionsOpen,
}: PreflightMemoryListProps) {
  return (
    <>
      <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 600,
            letterSpacing: "0.02em",
            textTransform: "uppercase",
            color: "var(--muted-text)",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Shield size={13} /> Always active ({data.always_active.length})
        </div>
        {data.always_active.length === 0 ? (
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              border: "1px dashed var(--line)",
              background: "var(--surface-subtle)",
              fontSize: 12.5,
              color: "var(--muted-text)",
            }}
          >
            No standing corrections, directives, or pinned notes in this room.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {data.always_active.map((m) => (
              <MemoryCard key={m.memory_id} item={m} onEdit={onManageMemories} />
            ))}
          </div>
        )}
      </section>

      <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div
          style={{
            fontSize: 11.5,
            fontWeight: 600,
            letterSpacing: "0.02em",
            textTransform: "uppercase",
            color: "var(--muted-text)",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Sparkles size={13} /> Available to recall ({data.available_to_recall.length})
        </div>
        {data.available_to_recall.length === 0 ? (
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 10,
              border: "1px dashed var(--line)",
              background: "var(--surface-subtle)",
              fontSize: 12.5,
              color: "var(--muted-text)",
            }}
          >
            No additional searchable memories in scope.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {data.available_to_recall.map((m) => (
              <MemoryCard key={m.memory_id} item={m} onEdit={onManageMemories} showRecallBadges />
            ))}
          </div>
        )}
      </section>

      {data.exclusions.length > 0 && (
        <PreflightMemoryGroup
          data={data}
          exclusionsOpen={exclusionsOpen}
          setExclusionsOpen={setExclusionsOpen}
        />
      )}
    </>
  );
}

export function PreflightMemories({
  onManageMemories,
  data,
  loading,
  error,
  exclusionsOpen,
  setExclusionsOpen,
}: PreflightMemoriesProps) {
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        padding: "16px 18px 24px",
        display: "flex",
        flexDirection: "column",
        gap: 18,
      }}
    >
      {loading && (
        <div
          style={{
            padding: "18px 14px",
            borderRadius: 10,
            border: "1px solid var(--line)",
            background: "var(--card)",
            fontSize: 13,
            color: "var(--muted-text)",
          }}
        >
          Checking eligible memories…
        </div>
      )}
      {error && <div className="alert-box">{error}</div>}

      {data && (
        <PreflightMemoryList
          onManageMemories={onManageMemories}
          data={data}
          exclusionsOpen={exclusionsOpen}
          setExclusionsOpen={setExclusionsOpen}
        />
      )}
    </div>
  );
}
