import { isTitleDerivedFromBody, memoryScopeMeta } from "@/lib/memories/memory-text";
import { type GovernedMemory } from "@/lib/memories/memory-types";
import type { Dispatch, SetStateAction } from "react";
import { useMemoryActions } from "./hooks/useMemoryActions";
import { dateTime } from "@/lib/format/times";
import { Brain, Check, Sparkles, Trash2, Undo2 } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { MemoryRowHeader } from "./MemoryRowHeader";

export type MemoryListProps = {
  memories: GovernedMemory[];
  loading: boolean;
  tab: "space" | "personal" | "division" | "candidates";
  selectedId: string | null;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  visibleMemories: GovernedMemory[];
  memoryActions: ReturnType<typeof useMemoryActions>;
};
type MemoryRowFooterProps = {
  memoryActions: ReturnType<typeof useMemoryActions>;
  m: GovernedMemory;
};
function MemoryRowFooter({ memoryActions, m }: MemoryRowFooterProps) {
  const { handleConfirmCandidate, handleUndo, handleDelete } = memoryActions;

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 8,
        flexWrap: "wrap",
        paddingTop: 8,
        borderTop: "1px solid color-mix(in srgb, var(--line) 70%, transparent)",
      }}
    >
      <span className="lbl" style={{ overflowWrap: "anywhere" }}>
        {m.space_name ? `${m.space_name} · ` : m.division_name ? `${m.division_name} · ` : ""}
        {m.subject_key ? `${m.subject_key} · ` : ""}v{m.version} · {dateTime(m.updated_at)}
      </span>
      <div style={{ display: "flex", gap: 4, alignItems: "center" }} onClick={(e) => e.stopPropagation()}>
        {m.status === "candidate" && (
          <Button size="sm" variant="accent" onClick={() => void handleConfirmCandidate(m)}>
            <Check size={12} /> Save across sessions
          </Button>
        )}
        {(m.origin === "agent" || m.origin === "extractor" || Boolean(m.supersedes_id)) && m.can_edit && (
          <Button size="sm" variant="ghost" title="Undo save" onClick={() => void handleUndo(m)}>
            <Undo2 size={12} /> Undo
          </Button>
        )}
        {m.can_delete && (
          <Button size="sm" variant="ghost" title="Delete memory" onClick={() => void handleDelete(m)}>
            <Trash2 size={12} />
          </Button>
        )}
      </div>
    </div>
  );
}
export function MemoryList({
  memories,
  loading,
  tab,
  selectedId,
  setSelectedId,
  visibleMemories,
  memoryActions,
}: MemoryListProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {loading && memories.length === 0 ? (
        <div
          style={{
            padding: "20px 16px",
            borderRadius: 12,
            border: "1px solid var(--line)",
            background: "var(--card)",
            color: "var(--muted-text)",
            fontSize: 13,
          }}
        >
          Loading memories…
        </div>
      ) : visibleMemories.length === 0 ? (
        <div className="page-empty">
          <Brain size={22} />
          <h2>No memories here yet</h2>
          <p>
            {tab === "candidates"
              ? "Repeated patterns noticed across sessions appear here before becoming permanent."
              : "Create a personal memory or correct an agent during a session to see it governed here."}
          </p>
        </div>
      ) : (
        visibleMemories.map((m) => {
          const selected = selectedId === m.memory_id;
          const derived = isTitleDerivedFromBody(m.title, m.body);
          const sc = memoryScopeMeta(m.effective_scope || m.scope);
          const clippedBody = m.body.length > 210 ? `${m.body.slice(0, 210).trimEnd()}…` : m.body;

          return (
            <div
              key={m.memory_id}
              role="button"
              tabIndex={0}
              onClick={() => setSelectedId(m.memory_id)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setSelectedId(m.memory_id);
                }
              }}
              style={{
                border: `1px solid ${selected ? "var(--brand-accent)" : "var(--line)"}`,
                borderRadius: 12,
                padding: "13px 15px",
                background: selected
                  ? "color-mix(in srgb, var(--brand-accent) 7%, var(--card))"
                  : "var(--card)",
                boxShadow: selected
                  ? "0 0 0 1px color-mix(in srgb, var(--brand-accent) 30%, transparent), var(--shadow-card)"
                  : "var(--shadow-card)",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                gap: 8,
                transition: "border-color 140ms ease, background-color 140ms ease",
              }}
            >
              <MemoryRowHeader m={m} derived={derived} clippedBody={clippedBody} />

              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <Badge variant={sc.variant} title={sc.hint}>
                  {sc.label}
                </Badge>
                <Badge variant={m.authority === "directive" ? "success" : "secondary"}>{m.authority}</Badge>
                <Badge variant="outline">{m.kind}</Badge>
                {m.graduation_ready && (
                  <Badge variant="warning">
                    <Sparkles size={11} /> Seen in {m.distinct_sessions} sessions — Ready to save
                  </Badge>
                )}
                {m.shared_room_opt_in && <Badge variant="outline">Shared-room opt-in</Badge>}
                {m.untrusted && <Badge variant="warning">Untrusted data</Badge>}
              </div>

              <MemoryRowFooter memoryActions={memoryActions} m={m} />
            </div>
          );
        })
      )}
    </div>
  );
}
