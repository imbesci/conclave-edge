import { isTitleDerivedFromBody } from "@/lib/memories/memory-text";

export function MemoryCard({ evidence, onClose }: { evidence: Record<string, any>; onClose: () => void }) {
  const memTitle = String(evidence["title"] || "Agent Memory");
  const memText = evidence["text"] ? String(evidence["text"]) : "";
  const derivedMem = Boolean(memText && isTitleDerivedFromBody(memTitle, memText));
  return (
    <div className="flex flex-col gap-2">
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        {!derivedMem && <strong style={{ fontSize: 14 }}>{memTitle}</strong>}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {evidence["scope"] && <span className="pill">{String(evidence["scope"])}</span>}
          {evidence["authority"] && <span className="pill">{String(evidence["authority"])}</span>}
          {evidence["memory_kind"] && <span className="pill">{String(evidence["memory_kind"])}</span>}
        </div>
      </div>
      {memText && (
        <div
          style={{
            fontSize: derivedMem ? 13.5 : 13,
            fontWeight: derivedMem ? 500 : 400,
            lineHeight: 1.55,
            whiteSpace: "pre-wrap",
          }}
        >
          {memText}
        </div>
      )}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <span className="lbl">
          {evidence["created_by"] ? `By ${String(evidence["created_by"])}` : ""}
          {evidence["memory_id"] ? ` · ${String(evidence["memory_id"])}` : ""}
        </span>
        {evidence["memory_id"] && (
          <a
            href={`/memories/${encodeURIComponent(String(evidence["memory_id"]))}`}
            className="link-btn"
            style={{ fontSize: 12 }}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              const href = `/memories/${encodeURIComponent(String(evidence["memory_id"]))}`;
              window.history.pushState(null, "", href);
              window.dispatchEvent(new PopStateEvent("popstate"));
              onClose();
            }}
          >
            Manage in Memories →
          </a>
        )}
      </div>
    </div>
  );
}
