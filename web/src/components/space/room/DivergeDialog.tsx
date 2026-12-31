import { Button } from "@/components/ui/Button";
import type { SpaceDetail, Message } from "@/lib/api";
import { GitBranch, X } from "lucide-react";
import { usePanelState } from "./hooks/usePanelState";
import type { Dispatch, SetStateAction } from "react";

type DivergeDialogProps = {
  space: SpaceDetail | undefined;
  divergeMessage: Message;
  panels: ReturnType<typeof usePanelState>;
  submitDiverge: (e: React.FormEvent) => Promise<void>;
};
type DivergeFormProps = {
  space: SpaceDetail | undefined;
  submitDiverge: (e: React.FormEvent) => Promise<void>;
  setDivergeMessage: Dispatch<SetStateAction<Message | null>>;
  divergePrompt: string;
  setDivergePrompt: Dispatch<SetStateAction<string>>;
  divergeName: string;
  setDivergeName: Dispatch<SetStateAction<string>>;
  diverging: boolean;
};

function DivergeForm({
  space,
  submitDiverge,
  setDivergeMessage,
  divergePrompt,
  setDivergePrompt,
  divergeName,
  setDivergeName,
  diverging,
}: DivergeFormProps) {
  return (
    <form
      onSubmit={(e) => void submitDiverge(e)}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl">Ask in the new personal session (optional)</span>
        <textarea
          autoFocus
          rows={3}
          value={divergePrompt}
          onChange={(e) => setDivergePrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submitDiverge(e);
            }
          }}
          placeholder="Type a new question to immediately ask the agent in the diverged session, or leave blank to just fork…"
          aria-label="Divergent opening question"
          style={{
            borderRadius: 8,
            border: "1px solid var(--input)",
            background: "var(--card)",
            color: "var(--text)",
            padding: "8px 10px",
            fontSize: 13,
            fontFamily: "inherit",
            resize: "vertical",
          }}
        />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl">Session name (optional)</span>
        <input
          type="text"
          value={divergeName}
          onChange={(e) => setDivergeName(e.target.value)}
          placeholder={`Diverged · ${space?.name ?? "Session"}`}
          aria-label="Diverged session name"
          style={{
            height: 32,
            borderRadius: 7,
            border: "1px solid var(--input)",
            background: "var(--card)",
            color: "var(--text)",
            padding: "0 10px",
            fontSize: 13,
          }}
        />
      </label>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={diverging}
          onClick={() => setDivergeMessage(null)}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="accent" disabled={diverging}>
          <GitBranch size={13} />
          {diverging ? "Diverging…" : divergePrompt.trim() ? "Diverge & ask" : "Diverge session"}
        </Button>
      </div>
    </form>
  );
}

export function DivergeDialog({ space, divergeMessage, panels, submitDiverge }: DivergeDialogProps) {
  const { setDivergeMessage, divergePrompt, setDivergePrompt, divergeName, setDivergeName, diverging } =
    panels;

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Diverge into a new personal session"
      onClick={() => !diverging && setDivergeMessage(null)}
    >
      <div className="dialog" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <GitBranch size={15} className="text-blue-500" />
            <strong>Diverge from here</strong>
          </div>
          <Button
            size="icon"
            variant="ghost"
            disabled={diverging}
            aria-label="Close diverge dialog"
            onClick={() => setDivergeMessage(null)}
          >
            <X size={14} />
          </Button>
        </div>
        <p className="lbl" style={{ marginBottom: 10 }}>
          Creates a new personal session with conversation history, pinned notes, and files up to this
          message. Later turns are excluded.
        </p>
        <div
          className="aside-card"
          style={{
            marginBottom: 12,
            fontSize: 12.5,
            color: "var(--soft)",
            maxHeight: 92,
            overflow: "hidden",
            overflowWrap: "anywhere",
          }}
        >
          {String(divergeMessage.body?.text ?? divergeMessage.body?.prompt ?? "")
            .trim()
            .slice(0, 220)}
          {String(divergeMessage.body?.text ?? divergeMessage.body?.prompt ?? "").trim().length > 220
            ? "…"
            : ""}
        </div>
        <DivergeForm
          space={space}
          submitDiverge={submitDiverge}
          setDivergeMessage={setDivergeMessage}
          divergePrompt={divergePrompt}
          setDivergePrompt={setDivergePrompt}
          divergeName={divergeName}
          setDivergeName={setDivergeName}
          diverging={diverging}
        />
      </div>
    </div>
  );
}
