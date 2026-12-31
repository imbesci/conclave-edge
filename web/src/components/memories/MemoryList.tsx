import { isTitleDerivedFromBody, memoryScopeMeta } from "@/lib/memories/memory-text";
import { type GovernedMemory } from "@/lib/memories/memory-types";
import type { Dispatch, SetStateAction } from "react";
import { useMemoryActions } from "./hooks/useMemoryActions";
import { dateTime } from "@/lib/format/times";
import { Brain, Check, Sparkles, Trash2, Undo2, Plus } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { MemoryRowHeader } from "./MemoryRowHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";

export type MemoryListProps = {
  memories: GovernedMemory[];
  loading: boolean;
  tab: "space" | "personal" | "division" | "candidates";
  selectedId: string | null;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  visibleMemories: GovernedMemory[];
  memoryActions: ReturnType<typeof useMemoryActions>;
  setCreating: Dispatch<SetStateAction<boolean>>;
};
type MemoryRowMetaProps = { m: GovernedMemory };
function MemoryRowMeta({ m }: MemoryRowMetaProps) {
  const scope = memoryScopeMeta(m.effective_scope || m.scope);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={scope.variant} title={scope.hint}>
        {scope.label}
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
      <span className="lbl ml-1 font-mono text-[11px] [overflow-wrap:anywhere]">
        {m.space_name ? `${m.space_name} · ` : m.division_name ? `${m.division_name} · ` : ""}
        {m.subject_key ? `${m.subject_key} · ` : ""}v{m.version} · {dateTime(m.updated_at)}
      </span>
    </div>
  );
}
type MemoryRowActionsProps = { memoryActions: ReturnType<typeof useMemoryActions>; m: GovernedMemory };
function MemoryRowActions({ memoryActions, m }: MemoryRowActionsProps) {
  const { handleConfirmCandidate, handleUndo, handleDelete } = memoryActions;

  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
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
  setCreating,
}: MemoryListProps) {
  return (
    <div className={visibleMemories.length > 0 ? "tactile-hairline-list" : "flex flex-col gap-2.5"}>
      {loading && memories.length === 0 ? (
        <ListSkeleton rows={4} />
      ) : visibleMemories.length === 0 ? (
        <EmptyState
          icon={<Brain size={20} />}
          title="No memories here yet"
          description={
            tab === "candidates"
              ? "Repeated patterns noticed across chats appear here before becoming permanent."
              : "Create a personal memory or correct an agent during a chat to see it governed here."
          }
          action={
            tab === "personal" ? (
              <Button variant="accent" onClick={() => setCreating(true)}>
                <Plus size={14} /> New personal memory
              </Button>
            ) : undefined
          }
        />
      ) : (
        visibleMemories.map((m) => {
          const selected = selectedId === m.memory_id;
          const derived = isTitleDerivedFromBody(m.title, m.body);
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
              className={cn(
                "flex cursor-pointer flex-col gap-2 border-b border-border px-2.5 py-3.5 transition-colors hover:bg-[var(--hover)]",
                selected && "bg-[var(--hover)] shadow-[inset_2px_0_0_var(--brand-accent)]",
              )}
            >
              <MemoryRowHeader m={m} derived={derived} clippedBody={clippedBody} />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <MemoryRowMeta m={m} />
                <MemoryRowActions memoryActions={memoryActions} m={m} />
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
