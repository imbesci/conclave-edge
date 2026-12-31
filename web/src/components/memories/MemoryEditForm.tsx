import type { MemoryAuthority, MemoryDetail } from "@/lib/memories/memory-types";
import type { Dispatch, SetStateAction } from "react";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";

type MemoryEditFormProps = {
  editAuthority: MemoryAuthority;
  setEditAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  detail: MemoryDetail;
  setEditing: Dispatch<SetStateAction<boolean>>;
  editTitle: string;
  setEditTitle: Dispatch<SetStateAction<string>>;
  editBody: string;
  setEditBody: Dispatch<SetStateAction<string>>;
  editKeywords: string;
  setEditKeywords: Dispatch<SetStateAction<string>>;
  editOptIn: boolean;
  setEditOptIn: Dispatch<SetStateAction<boolean>>;
  savingEdit: boolean;
  handleSaveEdit: (e: React.FormEvent) => Promise<void>;
};
export function MemoryEditForm({
  editAuthority,
  setEditAuthority,
  detail,
  setEditing,
  editTitle,
  setEditTitle,
  editBody,
  setEditBody,
  editKeywords,
  setEditKeywords,
  editOptIn,
  setEditOptIn,
  savingEdit,
  handleSaveEdit,
}: MemoryEditFormProps) {
  return (
    <form
      onSubmit={(e) => void handleSaveEdit(e)}
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Title" />
      <textarea
        rows={4}
        required
        value={editBody}
        onChange={(e) => setEditBody(e.target.value)}
        className="sidecard-textarea"
        style={{
          background: "var(--surface-subtle)",
          borderRadius: 8,
          padding: "10px 12px",
        }}
      />
      <Input
        value={editKeywords}
        onChange={(e) => setEditKeywords(e.target.value)}
        placeholder="Keywords (comma-separated)"
      />
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <select
          className="version-select"
          value={editAuthority}
          onChange={(e) => setEditAuthority(e.target.value as MemoryAuthority)}
        >
          <option value="directive">Directive</option>
          <option value="data">Data</option>
        </select>
        {detail.scope === "personal" && editAuthority === "directive" && detail.label_ids.length === 0 && (
          <label className="lbl" style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
            <input type="checkbox" checked={editOptIn} onChange={(e) => setEditOptIn(e.target.checked)} />
            Opt in for shared rooms
          </label>
        )}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" type="submit" disabled={savingEdit}>
          {savingEdit ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
