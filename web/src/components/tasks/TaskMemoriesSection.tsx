import { isTitleDerivedFromBody } from "@/lib/memories/memory-text";
import { type TaskSourcedMemory } from "@/lib/memories/memory-types";
import { Badge } from "../ui/Badge";

type TaskMemoriesSectionProps = { sourcedMemories: TaskSourcedMemory[] };
export function TaskMemoriesSection({ sourcedMemories }: TaskMemoriesSectionProps) {
  return (
    <section>
      <h2 className="page-sec-title run-h">Memories used ({sourcedMemories.length})</h2>
      <div className="inbox-stack">
        {sourcedMemories.map((m) => {
          const derived = Boolean(m.snippet && isTitleDerivedFromBody(m.title, m.snippet));
          return (
            <div key={m.memory_id} className="inbox-card">
              <div className="inbox-card-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong>{derived ? m.snippet : m.title}</strong>
                  <Badge>{m.scope}</Badge>
                  <Badge>{m.authority}</Badge>
                  <Badge>{m.kind}</Badge>
                  {m.deleted && <Badge variant="warning">Removed</Badge>}
                </div>
                {!m.deleted && (
                  <a
                    href={`/memories/${encodeURIComponent(m.memory_id)}`}
                    className="link-btn"
                    style={{ fontSize: 12 }}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      window.history.pushState(null, "", `/memories/${encodeURIComponent(m.memory_id)}`);
                      window.dispatchEvent(new PopStateEvent("popstate"));
                    }}
                  >
                    Edit in Memories →
                  </a>
                )}
              </div>
              {m.snippet && !derived && (
                <div className="lbl" style={{ marginTop: 4 }}>
                  {m.snippet}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
