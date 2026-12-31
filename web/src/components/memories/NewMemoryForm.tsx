import { X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Input } from "../ui/Input";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import type { MemoryAuthority, MemoryKind } from "@/lib/memories/memory-types";
import { NewMemoryDetails } from "./NewMemoryDetails";
import { useNewMemoryForm } from "./hooks/useNewMemoryForm";

type NewMemoryHeaderProps = { setCreating: Dispatch<SetStateAction<boolean>> };
export function NewMemoryHeader({ setCreating }: NewMemoryHeaderProps) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <strong style={{ fontSize: 14.5 }}>New personal memory</strong>
          <Badge variant="accent">Personal · all your chats</Badge>
        </div>
        <p style={{ margin: "3px 0 0", fontSize: 12.5, color: "var(--muted-text)" }}>
          Applies automatically across all your personal sessions. Stay off in shared rooms unless you opt in
          below.
        </p>
      </div>
      <button
        type="button"
        className="head-icon-btn"
        onClick={() => setCreating(false)}
        aria-label="Close"
        style={{ width: 28, height: 28 }}
      >
        <X size={15} />
      </button>
    </div>
  );
}
type NewMemoryActionsProps = { setCreating: Dispatch<SetStateAction<boolean>>; savingNew: boolean };
export function NewMemoryActions({ setCreating, savingNew }: NewMemoryActionsProps) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "flex-end",
        gap: 8,
        paddingTop: 4,
        borderTop: "1px solid var(--line)",
      }}
    >
      <Button size="sm" variant="ghost" onClick={() => setCreating(false)}>
        Cancel
      </Button>
      <Button size="sm" variant="accent" type="submit" disabled={savingNew}>
        {savingNew ? "Saving…" : "Save memory"}
      </Button>
    </div>
  );
}
type NewMemoryFormProps = {
  newAuthority: MemoryAuthority;
  setNewAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  setCreating: Dispatch<SetStateAction<boolean>>;
  newTitle: string;
  setNewTitle: Dispatch<SetStateAction<string>>;
  newBody: string;
  setNewBody: Dispatch<SetStateAction<string>>;
  newKind: MemoryKind;
  setNewKind: Dispatch<SetStateAction<MemoryKind>>;
  newMemoryForm: ReturnType<typeof useNewMemoryForm>;
};
export function NewMemoryForm({
  newAuthority,
  setNewAuthority,
  setCreating,
  newTitle,
  setNewTitle,
  newBody,
  setNewBody,
  newKind,
  setNewKind,
  newMemoryForm,
}: NewMemoryFormProps) {
  const { newOptIn, setNewOptIn, savingNew, handleCreate } = newMemoryForm;

  return (
    <form
      onSubmit={(e) => void handleCreate(e)}
      style={{
        border: "1px solid var(--line-strong)",
        borderRadius: 12,
        padding: "18px 20px",
        background: "var(--card)",
        boxShadow: "var(--shadow-card)",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        maxWidth: 740,
      }}
    >
      <NewMemoryHeader setCreating={setCreating} />
      <Input
        value={newTitle}
        onChange={(e) => setNewTitle(e.target.value)}
        placeholder="Short title (e.g. Report currency in USD millions)"
      />
      <textarea
        rows={3}
        required
        value={newBody}
        onChange={(e) => setNewBody(e.target.value)}
        placeholder="Rule, preference, or reference note for agents to follow…"
        className="sidecard-textarea"
        style={{ background: "var(--surface-subtle)", borderRadius: 8, padding: "10px 12px" }}
      />
      <NewMemoryDetails
        newKind={newKind}
        setNewKind={setNewKind}
        newAuthority={newAuthority}
        setNewAuthority={setNewAuthority}
        newMemoryForm={newMemoryForm}
      />
      {newAuthority === "directive" && (
        <label className="lbl" style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={newOptIn} onChange={(e) => setNewOptIn(e.target.checked)} />
          Allow in shared rooms (unlabelled style directives only; always suppressed in Teams-bridged rooms)
        </label>
      )}
      <NewMemoryActions setCreating={setCreating} savingNew={savingNew} />
    </form>
  );
}
