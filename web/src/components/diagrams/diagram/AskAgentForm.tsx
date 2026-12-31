import { Button } from "@/components/ui/Button";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { useDiagramAgent } from "./useDiagramAgent";
import { Sparkles } from "lucide-react";

type AskAgentFormProps = {
  selectedElements: SelectedDiagramElement[];
  diagramAgent: ReturnType<typeof useDiagramAgent>;
};
export function AskAgentForm({ selectedElements, diagramAgent }: AskAgentFormProps) {
  const {
    setAgentOpen,
    agentPrompt,
    setAgentPrompt,
    agentBusy,
    scopeToSelection,
    setScopeToSelection,
    handleAskAgent,
  } = diagramAgent;

  return (
    <div className="border-b border-border bg-background/95 px-4 py-3 backdrop-blur-md">
      <form
        className="mx-auto flex max-w-[780px] flex-col gap-2 rounded-2xl border border-[var(--line-strong)] bg-card px-3.5 py-2.5 shadow-[var(--shadow-composer)] focus-within:border-ring"
        onSubmit={(e) => void handleAskAgent(e)}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Sparkles size={15} className="shrink-0 text-[var(--brand-accent)]" />
          <input
            value={agentPrompt}
            onChange={(e) => setAgentPrompt(e.target.value)}
            placeholder={
              selectedElements.length > 0
                ? "Ask Conclave to review, explain, or revise the selected elements…"
                : "Ask Conclave to add components, connect services, reorganize, or annotate this diagram…"
            }
            className="h-8 min-w-[200px] flex-1 border-0 bg-transparent text-[13.5px] text-foreground placeholder:text-muted-foreground focus:outline-hidden"
            autoFocus
          />
          <Button type="button" size="sm" variant="ghost" onClick={() => setAgentOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" size="sm" variant="accent" disabled={!agentPrompt.trim() || agentBusy}>
            {agentBusy ? "Starting…" : "Ask agent"}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-1.5 text-[11.5px] text-muted-foreground">
          {selectedElements.length > 0 ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-foreground">
              <input
                type="checkbox"
                checked={scopeToSelection}
                onChange={(e) => setScopeToSelection(e.target.checked)}
              />
              <span>
                Focus on {selectedElements.length} selected element
                {selectedElements.length === 1 ? "" : "s"}:{" "}
                {selectedElements
                  .slice(0, 3)
                  .map((el) => el.label || el.type)
                  .join(", ")}
                {selectedElements.length > 3 ? ` +${selectedElements.length - 3} more` : ""}
              </span>
            </label>
          ) : (
            <span>
              Your live canvas edits stay visible to Conclave and are preserved when it applies updates.
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
