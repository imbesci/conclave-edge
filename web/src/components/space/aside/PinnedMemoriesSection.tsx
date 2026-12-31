import { Button } from "@/components/ui/Button";
import type { RoomMemory } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Plus, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { useNewPin } from "./hooks/useNewPin";

type PinnedMemoriesSectionProps = {
  memories: RoomMemory[];
  closed: boolean;
  highlightedNoteId: string | null;
  pinFormOpen: boolean;
  setPinFormOpen: Dispatch<SetStateAction<boolean>>;
  newPin: ReturnType<typeof useNewPin>;
  deletePin: (memoryId: string) => Promise<void>;
};

type PinnedMemoryListProps = {
  memories: RoomMemory[];
  closed: boolean;
  highlightedNoteId: string | null;
  deletePin: (memoryId: string) => Promise<void>;
};

function PinnedMemoryList({ memories, closed, highlightedNoteId, deletePin }: PinnedMemoryListProps) {
  return (
    <div className="sidecard-list">
      {memories.map((m) => (
        <div
          key={m.memory_id}
          data-note-id={m.memory_id}
          data-highlighted={highlightedNoteId === m.memory_id ? "true" : undefined}
          className={cn("sidecard-pin-card", highlightedNoteId === m.memory_id && "is-search-focus")}
        >
          <div className="sidecard-pin-top">
            <strong className="sidecard-pin-title">{m.title}</strong>
            {!closed && (
              <button
                type="button"
                className="icon-tiny sidecard-row-act"
                title="Remove pinned note"
                aria-label="Remove pinned note"
                onClick={() => void deletePin(m.memory_id)}
              >
                <Trash2 size={11} />
              </button>
            )}
          </div>
          <div className="sidecard-pin-body">
            {m.body.slice(0, 200)}
            {m.body.length > 200 ? "…" : ""}
          </div>
          {m.agent_visible === false && (
            <div className="lbl" style={{ marginTop: 4, color: "var(--warn-ink)" }}>
              Pre-join epoch · hidden from agents
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function PinnedMemoriesSection({
  memories,
  closed,
  highlightedNoteId,
  pinFormOpen,
  setPinFormOpen,
  newPin,
  deletePin,
}: PinnedMemoriesSectionProps) {
  const { pinTitle, setPinTitle, pinBody, setPinBody, pinning, createPin } = newPin;

  return (
    <section className="sidecard-sec" aria-label="Pinned for agents">
      <div className="sidecard-head">
        <span className="sidecard-title">Pinned for agents</span>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <a href="/memories" className="link-btn" style={{ fontSize: 11.5 }}>
            All memories
          </a>
          {!closed && (
            <button
              type="button"
              className="icon-tiny"
              title="Add a note the agents always keep in mind"
              aria-label="Add a pinned note"
              onClick={() => setPinFormOpen((o) => !o)}
            >
              <Plus size={14} />
            </button>
          )}
        </div>
      </div>

      {pinFormOpen && (
        <form onSubmit={(e) => void createPin(e)} className="sidecard-form-card">
          <input
            value={pinTitle}
            onChange={(e) => setPinTitle(e.target.value)}
            placeholder="Note title"
            className="sidecard-input"
          />
          <textarea
            rows={3}
            required
            value={pinBody}
            onChange={(e) => setPinBody(e.target.value)}
            placeholder="Key assumption, thesis, or constraint for agents in this space…"
            className="sidecard-textarea"
          />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
            <Button size="sm" variant="ghost" onClick={() => setPinFormOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="accent" type="submit" disabled={pinning}>
              Save
            </Button>
          </div>
        </form>
      )}

      {memories.length > 0 ? (
        <PinnedMemoryList
          memories={memories}
          closed={closed}
          highlightedNoteId={highlightedNoteId}
          deletePin={deletePin}
        />
      ) : !pinFormOpen ? (
        <div className="sidecard-empty">
          {closed ? "No pinned notes." : "Pin key assumptions or rules for agents."}
        </div>
      ) : null}
    </section>
  );
}
