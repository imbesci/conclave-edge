import { dateTime } from "@/lib/format/times";
import { Clock } from "lucide-react";
import type { MemoryTechnicalDetailsProps } from "./memories-types";

export function MemoryTechnicalDetails({ detail }: MemoryTechnicalDetailsProps) {
  return (
    <div style={{ padding: "0 18px 16px" }}>
      <details>
        <summary
          className="lbl"
          style={{
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontWeight: 550,
          }}
        >
          <Clock size={12} /> Version history ({detail.versions.length})
        </summary>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
          {detail.versions.map((v) => (
            <div
              key={v.version_id}
              style={{
                padding: "9px 11px",
                borderRadius: 8,
                border: "1px solid var(--line)",
                background: "var(--surface-subtle)",
                fontSize: 12,
              }}
            >
              <div className="lbl">
                v{v.version} · {v.edited_by_name || v.edited_by} · {v.change_note} · {dateTime(v.created_at)}
              </div>
              <div style={{ marginTop: 4, color: "var(--text)" }}>{v.body}</div>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
