import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { EligibleMemoriesResponse } from "@/lib/memories/memory-types";
import { Brain, ExternalLink, X } from "lucide-react";

type PreflightHeaderProps = {
  onClose: () => void;
  onManageMemories: (memoryId?: string) => void;
  data: EligibleMemoriesResponse | null;
};
export function PreflightHeader({ onClose, onManageMemories, data }: PreflightHeaderProps) {
  return (
    <div
      style={{
        flex: "none",
        padding: "16px 18px 14px",
        background: "var(--card)",
        borderBottom: "1px solid var(--line)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: "var(--accent-bg)",
              border: "1px solid var(--accent-line)",
              color: "var(--accent-ink)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Brain size={15} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h2
              style={{
                margin: 0,
                fontSize: 15,
                fontWeight: 600,
                letterSpacing: "-0.01em",
                color: "var(--text)",
              }}
            >
              What this task can source
            </h2>
          </div>
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
          <Button size="sm" variant="outline" onClick={() => onManageMemories()}>
            Manage all <ExternalLink size={12} />
          </Button>
          <button
            type="button"
            className="head-icon-btn"
            onClick={onClose}
            aria-label="Close"
            style={{ width: 28, height: 28 }}
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45, color: "var(--muted-text)" }}>
        Dry-run preview using the exact same eligibility rules the agent runtime uses. Nothing is read or
        logged.
      </p>

      {data && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Badge variant="outline">{data.total_eligible} eligible</Badge>
          <Badge variant={data.always_active.length > 0 ? "success" : "outline"}>
            {data.always_active.length} always active
          </Badge>
          <Badge variant="outline">{data.available_to_recall.length} searchable</Badge>
          {(data.bridged || data.teams_bridged) && (
            <Badge variant="warning">Bridged room · personal memories suppressed</Badge>
          )}
          {!data.autonomous_memory_enabled && <Badge variant="warning">Autonomous memory off</Badge>}
        </div>
      )}
    </div>
  );
}
