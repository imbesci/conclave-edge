import { Badge } from "@/components/ui/Badge";
import { memoryScopeMeta, isTitleDerivedFromBody } from "@/lib/memories/memory-text";
import { type EligibleMemoryItem } from "@/lib/memories/memory-types";
import { Lock } from "lucide-react";

type MemoryCardHeaderProps = {
  item: EligibleMemoryItem;
  onEdit: (memoryId: string) => void;
  showRecallBadges: boolean;
  scope: { label: string; hint: string; variant: "accent" | "secondary" | "outline" };
};

function MemoryCardHeader({ item, onEdit, showRecallBadges, scope }: MemoryCardHeaderProps) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 8,
        paddingTop: 8,
        borderTop: "1px solid color-mix(in srgb, var(--line) 70%, transparent)",
      }}
    >
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <Badge variant={scope.variant} title={scope.hint}>
          {scope.label}
        </Badge>
        <Badge variant={item.authority === "directive" ? "success" : "secondary"}>
          {item.authority === "directive" ? "Directive" : "Reference"}
        </Badge>
        {showRecallBadges && item.predicted_push && <Badge variant="success">Matches draft</Badge>}
        {showRecallBadges && item.has_labels && (
          <Badge variant="warning">
            <Lock size={10} /> Pull only
          </Badge>
        )}
      </div>
      <button
        type="button"
        className="link-btn"
        style={{ fontSize: 12, fontWeight: 500, flexShrink: 0 }}
        onClick={() => onEdit(item.memory_id)}
      >
        Edit
      </button>
    </div>
  );
}

export function MemoryCard({
  item,
  onEdit,
  showRecallBadges = false,
}: {
  item: EligibleMemoryItem;
  onEdit: (memoryId: string) => void;
  showRecallBadges?: boolean;
}) {
  const scope = memoryScopeMeta(item.scope);
  const derived = isTitleDerivedFromBody(item.title, item.body);
  const bodyClip = item.body.length > 220 ? `${item.body.slice(0, 220).trimEnd()}…` : item.body;

  return (
    <div
      style={{
        border: "1px solid var(--line)",
        borderRadius: 10,
        padding: "12px 14px",
        background: "var(--card)",
        boxShadow: "var(--shadow-card)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      {derived ? (
        <div
          style={{
            fontSize: 13.5,
            fontWeight: 500,
            lineHeight: 1.48,
            color: "var(--text)",
            overflowWrap: "anywhere",
          }}
        >
          {bodyClip}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div
            style={{
              fontSize: 13.5,
              fontWeight: 600,
              lineHeight: 1.4,
              color: "var(--text)",
              overflowWrap: "anywhere",
            }}
          >
            {item.title}
          </div>
          <div
            style={{
              fontSize: 12.5,
              lineHeight: 1.5,
              color: "var(--muted-text)",
              overflowWrap: "anywhere",
            }}
          >
            {bodyClip}
          </div>
        </div>
      )}

      <MemoryCardHeader item={item} onEdit={onEdit} showRecallBadges={showRecallBadges} scope={scope} />
    </div>
  );
}
