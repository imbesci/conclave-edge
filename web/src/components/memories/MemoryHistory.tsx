import type { MemoryDetail } from "@/lib/memories/memory-types";
import { dateTime } from "@/lib/format/times";
import { Eye } from "lucide-react";

type MemoryHistoryProps = { detail: MemoryDetail };
export function MemoryHistory({ detail }: MemoryHistoryProps) {
  return (
    <section style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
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
        <Eye size={13} /> Why Conclave saved this ({detail.evidence.length})
      </div>
      {detail.evidence.length === 0 ? (
        <div className="lbl">No provenance records.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {detail.evidence.slice(0, 8).map((ev) => (
            <div
              key={ev.evidence_id}
              style={{
                padding: "9px 11px",
                borderRadius: 8,
                border: "1px solid var(--line)",
                borderLeft: "2px solid var(--brand-accent)",
                background: "var(--surface-subtle)",
                fontSize: 12.5,
              }}
            >
              <div className="lbl" style={{ marginBottom: ev.quote ? 4 : 0 }}>
                {ev.kind} · {ev.speaker_name || ev.speaker_id || "system"}
                {ev.space_name ? ` · ${ev.space_name}` : ""} · {dateTime(ev.created_at)}
              </div>
              {ev.quote && <div style={{ color: "var(--text)", lineHeight: 1.45 }}>“{ev.quote}”</div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
