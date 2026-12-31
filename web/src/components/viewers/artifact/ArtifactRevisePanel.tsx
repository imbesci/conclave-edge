import { ModeSelect } from "@/components/ui/ModeSelect";
import { Button } from "@/components/ui/Button";
import type { ArtifactComment } from "@/lib/api";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { ReviewRole } from "@/lib/review/review-types";
import { Sparkles } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { useRevisionRequest } from "./hooks/useRevisionRequest";

export const QUICK_REVISIONS = [
  { label: "Tighten summary", prompt: "Tighten the executive summary to be punchier and decision-ready." },
  {
    label: "Audit citations",
    prompt: "Verify all numbers and claims against our cited sources and flag any gaps.",
  },
  {
    label: "Add sensitivity",
    prompt: "Add a downside / base / upside sensitivity breakdown with clear assumptions.",
  },
  {
    label: "Polish formatting",
    prompt: "Improve structure, tables, and visual hierarchy for an executive audience.",
  },
];
type ArtifactRevisePanelProps = {
  selectedDiagramElements: SelectedDiagramElement[];
  openComments: ArtifactComment[];
  mode: string;
  revisePrompt: string;
  setRevisePrompt: Dispatch<SetStateAction<string>>;
  reviseRole: ReviewRole;
  setReviseRole: Dispatch<SetStateAction<ReviewRole>>;
  includeComments: boolean;
  setIncludeComments: Dispatch<SetStateAction<boolean>>;
  revisionRequest: ReturnType<typeof useRevisionRequest>;
};
export function ArtifactRevisePanel({
  selectedDiagramElements,
  openComments,
  mode,
  revisePrompt,
  setRevisePrompt,
  reviseRole,
  setReviseRole,
  includeComments,
  setIncludeComments,
  revisionRequest,
}: ArtifactRevisePanelProps) {
  const { revising, scopeDiagramSelection, setScopeDiagramSelection, submitRevision } = revisionRequest;

  return (
    <div className="artifact-revise-panel">
      <div className="artifact-quick-chips">
        {QUICK_REVISIONS.map((q) => (
          <button
            key={q.label}
            type="button"
            className="chip"
            disabled={revising}
            onClick={() => setRevisePrompt(q.prompt)}
          >
            <Sparkles size={11} />
            {q.label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitRevision();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 8 }}
      >
        <textarea
          rows={2}
          value={revisePrompt}
          onChange={(e) => setRevisePrompt(e.target.value)}
          placeholder="Tell the agent how to revise this document (creates a new version)…"
          className="review-textarea"
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              Mode:
              <ModeSelect value={reviseRole} onChange={setReviseRole} className="version-select" />
            </label>
            {mode === "diagram" && selectedDiagramElements.length > 0 && (
              <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <input
                  type="checkbox"
                  checked={scopeDiagramSelection}
                  onChange={(e) => setScopeDiagramSelection(e.target.checked)}
                />
                Focus on {selectedDiagramElements.length} selected element
                {selectedDiagramElements.length === 1 ? "" : "s"}
              </label>
            )}
            {openComments.length > 0 && (
              <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <input
                  type="checkbox"
                  checked={includeComments}
                  onChange={(e) => setIncludeComments(e.target.checked)}
                />
                Address {openComments.length} open comment{openComments.length === 1 ? "" : "s"}
              </label>
            )}
          </div>
          <Button type="submit" size="sm" variant="accent" disabled={!revisePrompt.trim() || revising}>
            {revising ? "Starting…" : "Run revision"}
          </Button>
        </div>
      </form>
    </div>
  );
}
