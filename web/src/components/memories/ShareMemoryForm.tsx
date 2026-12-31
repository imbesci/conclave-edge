import type { Person } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { useMemoryActions } from "./hooks/useMemoryActions";

type ShareMemoryFormProps = {
  me: Person;
  people: Person[];
  setShareOpen: Dispatch<SetStateAction<boolean>>;
  memoryActions: ReturnType<typeof useMemoryActions>;
};
export function ShareMemoryForm({ me, people, setShareOpen, memoryActions }: ShareMemoryFormProps) {
  const { shareRecipients, setShareRecipients, shareNote, setShareNote, sharing, handleShareSubmit } =
    memoryActions;

  return (
    <form
      onSubmit={(e) => void handleShareSubmit(e)}
      style={{
        padding: 12,
        borderRadius: 10,
        border: "1px solid var(--line)",
        background: "var(--surface-subtle)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <strong style={{ fontSize: 13 }}>Share with colleagues (live link with re-acceptance)</strong>
      {people.filter((p) => p.principal_id !== me.principal_id).length > 0 && (
        <select
          className="version-select"
          value=""
          onChange={(e) => {
            const picked = e.target.value;
            if (!picked) return;
            const cur = shareRecipients
              .split(/[,\s]+/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (!cur.includes(picked)) {
              setShareRecipients([...cur, picked].join(", "));
            }
          }}
        >
          <option value="">Add a colleague…</option>
          {people
            .filter((p) => p.principal_id !== me.principal_id)
            .map((p) => (
              <option key={p.principal_id} value={p.principal_id}>
                {p.display_name} ({p.principal_id})
              </option>
            ))}
        </select>
      )}
      <Input
        value={shareRecipients}
        onChange={(e) => setShareRecipients(e.target.value)}
        placeholder="Selected colleagues (comma-separated IDs)"
        list="conclave-people-datalist"
      />
      <datalist id="conclave-people-datalist">
        {people
          .filter((p) => p.principal_id !== me.principal_id)
          .map((p) => (
            <option key={p.principal_id} value={p.principal_id}>
              {p.display_name}
            </option>
          ))}
      </datalist>
      <Input value={shareNote} onChange={(e) => setShareNote(e.target.value)} placeholder="Optional note" />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <Button size="sm" variant="ghost" onClick={() => setShareOpen(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" type="submit" disabled={sharing}>
          {sharing ? "Sharing…" : "Send offer"}
        </Button>
      </div>
    </form>
  );
}
