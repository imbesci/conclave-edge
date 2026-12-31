import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { useDiagramAgent } from "./useDiagramAgent";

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
    <form
      className="flex flex-col gap-2 border-b border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 max-[740px]:px-2.5 max-[740px]:py-2"
      onSubmit={(e) => void handleAskAgent(e)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={agentPrompt}
          onChange={(e) => setAgentPrompt(e.target.value)}
          placeholder={
            selectedElements.length > 0
              ? "Ask Conclave to review, explain, or revise the selected elements…"
              : "Ask Conclave to add components, connect services, reorganize, or annotate this diagram…"
          }
          className="flex-[1_1_320px]"
          autoFocus
        />
        <Button type="submit" size="sm" variant="accent" disabled={!agentPrompt.trim() || agentBusy}>
          {agentBusy ? "Starting…" : "Ask agent"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setAgentOpen(false)}>
          Cancel
        </Button>
      </div>
      {selectedElements.length > 0 && (
        <label className="lbl inline-flex items-center gap-1.5 text-[12px]">
          <input
            type="checkbox"
            checked={scopeToSelection}
            onChange={(e) => setScopeToSelection(e.target.checked)}
          />
          <span>
            Focus on {selectedElements.length} selected element{selectedElements.length === 1 ? "" : "s"}:{" "}
            {selectedElements
              .slice(0, 3)
              .map((el) => el.label || el.type)
              .join(", ")}
            {selectedElements.length > 3 ? ` +${selectedElements.length - 3} more` : ""}
          </span>
        </label>
      )}
      <div className="lbl text-[11.5px]">
        Your live canvas edits are visible to the agent and preserved when it applies updates.
      </div>
    </form>
  );
}
