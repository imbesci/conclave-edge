import { X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Input } from "../ui/Input";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import type { MemoryAuthority, MemoryKind } from "@/lib/memories/memory-types";
import { NewMemoryDetails } from "./NewMemoryDetails";
import { useNewMemoryForm } from "./hooks/useNewMemoryForm";
import { Switch } from "@/components/ui/Switch";
import { Textarea } from "@/components/ui/Textarea";

type NewMemoryHeaderProps = { setCreating: Dispatch<SetStateAction<boolean>> };
export function NewMemoryHeader({ setCreating }: NewMemoryHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-2.5">
      <div>
        <div className="flex items-center gap-2">
          <strong className="text-[14.5px] font-semibold">New personal memory</strong>
          <Badge variant="accent">Personal · all your chats</Badge>
        </div>
        <p className="mt-1 mb-0 text-[12.5px] text-muted-foreground">
          Applies automatically across all your personal chats. Stays off in shared spaces unless you opt in
          below.
        </p>
      </div>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-7"
        onClick={() => setCreating(false)}
        aria-label="Close"
      >
        <X size={15} />
      </Button>
    </div>
  );
}
type NewMemoryActionsProps = { setCreating: Dispatch<SetStateAction<boolean>>; savingNew: boolean };
export function NewMemoryActions({ setCreating, savingNew }: NewMemoryActionsProps) {
  return (
    <div className="flex justify-end gap-2 border-t border-border pt-3">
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
      className="flex max-w-[740px] flex-col gap-3 rounded-xl border border-[var(--line-strong)] bg-card p-5 shadow-[var(--shadow-card)]"
    >
      <NewMemoryHeader setCreating={setCreating} />
      <Input
        value={newTitle}
        onChange={(e) => setNewTitle(e.target.value)}
        placeholder="Short title (e.g. Report currency in USD millions)"
      />
      <Textarea
        rows={3}
        required
        value={newBody}
        onChange={(e) => setNewBody(e.target.value)}
        placeholder="Rule, preference, or reference note for agents to follow…"
      />
      <NewMemoryDetails
        newKind={newKind}
        setNewKind={setNewKind}
        newAuthority={newAuthority}
        setNewAuthority={setNewAuthority}
        newMemoryForm={newMemoryForm}
      />
      {newAuthority === "directive" && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-[var(--surface-subtle)] px-3 py-2">
          <label htmlFor="new-mem-opt-in" className="cursor-pointer text-[12.5px] text-muted-foreground">
            Allow in shared spaces (unlabelled style directives only; always suppressed in Teams-bridged
            spaces)
          </label>
          <Switch id="new-mem-opt-in" checked={newOptIn} onCheckedChange={setNewOptIn} />
        </div>
      )}
      <NewMemoryActions setCreating={setCreating} savingNew={savingNew} />
    </form>
  );
}
