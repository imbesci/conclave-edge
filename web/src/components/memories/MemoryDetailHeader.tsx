import type { MemoryDetail } from "@/lib/memories/memory-types";
import { AlertTriangle, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Badge } from "../ui/Badge";

type MemoryDetailHeaderProps = {
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  detail: MemoryDetail;
  editing: boolean;
  detailDerived: boolean;
  detailScope: { label: string; hint: string; variant: "accent" | "secondary" | "outline" } | null;
};
export function MemoryDetailHeader({
  setSelectedId,
  detail,
  editing,
  detailDerived,
  detailScope,
}: MemoryDetailHeaderProps) {
  return (
    <div
      style={{
        padding: "16px 18px 14px",
        borderBottom: "1px solid var(--line)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          {detailScope && (
            <Badge variant={detailScope.variant} title={detailScope.hint}>
              {detailScope.label}
            </Badge>
          )}
          <Badge variant={detail.authority === "directive" ? "success" : "secondary"}>
            {detail.authority}
          </Badge>
          <Badge variant="outline">{detail.kind}</Badge>
          {detail.status === "candidate" && <Badge variant="warning">Suggested</Badge>}
          {detail.untrusted && (
            <Badge variant="warning">
              <AlertTriangle size={11} /> Untrusted data
            </Badge>
          )}
        </div>
        <button
          type="button"
          className="head-icon-btn"
          onClick={() => setSelectedId(null)}
          aria-label="Close detail"
          style={{ width: 28, height: 28, flexShrink: 0 }}
        >
          <X size={15} />
        </button>
      </div>

      {!editing && !detailDerived && (
        <h3
          style={{
            margin: 0,
            fontSize: 16,
            fontWeight: 600,
            lineHeight: 1.35,
            color: "var(--text)",
          }}
        >
          {detail.title}
        </h3>
      )}

      <div className="lbl">
        {detailScope?.hint ? `${detailScope.hint} · ` : ""}v{detail.version} · Used {detail.hit_count} times
        {detail.subject_key ? ` · ${detail.subject_key}` : ""}
      </div>
    </div>
  );
}
