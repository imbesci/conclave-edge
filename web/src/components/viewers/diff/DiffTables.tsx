import type { SourceCitation, DiffResult } from "@/lib/api";
import { sourceLabel } from "@/lib/format/grouped-citations";

type DiffTablesProps = {
  onInspectCitation: (target: {
    source: SourceCitation;
    messageId?: string | null;
    taskId?: string | null;
  }) => void;
  diff: DiffResult;
};
export function DiffTables({ onInspectCitation, diff }: DiffTablesProps) {
  return (
    <section
      className="card"
      style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}
    >
      <div
        style={{
          fontSize: 12,
          fontWeight: 600,
          color: "var(--muted-text)",
        }}
      >
        Click-to-Verify cited sources
      </div>
      <div className="chips">
        {(diff.right["sources"] ?? []).map((src: SourceCitation) => (
          <button
            key={`r:${src.server}:${src.object_ref}`}
            className="chip"
            title={sourceLabel(src)}
            type="button"
            onClick={() =>
              onInspectCitation({
                source: src,
                messageId: diff.right["message_id"],
                taskId: diff.right["task_id"],
              })
            }
          >
            <span>{sourceLabel(src)}</span>
          </button>
        ))}
        {(diff.left["sources"] ?? []).map((src: SourceCitation) => (
          <button
            key={`l:${src.server}:${src.object_ref}`}
            className="chip"
            title={`Prior: ${sourceLabel(src)}`}
            type="button"
            style={{ opacity: 0.78 }}
            onClick={() =>
              onInspectCitation({
                source: src,
                messageId: diff.left["message_id"],
                taskId: diff.left["task_id"],
              })
            }
          >
            <span>Prior: {sourceLabel(src)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
