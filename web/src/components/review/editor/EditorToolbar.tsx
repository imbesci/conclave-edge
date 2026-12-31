import { Button } from "@/components/ui/Button";
import type { Artifact } from "@/lib/api";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import { cn } from "@/lib/utils";
import { Save, X } from "lucide-react";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { INPUT_CLS } from "./direct-editor-constants";

type EditorToolbarProps = {
  artifact: Artifact;
  onCancel: () => void;
  isChart: boolean;
  title: string;
  setTitle: Dispatch<SetStateAction<string>>;
  dirty: boolean;
  dirtyRef: RefObject<boolean>;
  note: string;
  setNote: Dispatch<SetStateAction<string>>;
  saving: boolean;
  save: (overwrite?: boolean) => Promise<void>;
  view: "split" | "preview" | "write";
  setView: Dispatch<SetStateAction<"split" | "preview" | "write">>;
};
export function EditorToolbar({
  artifact,
  onCancel,
  isChart,
  title,
  setTitle,
  dirty,
  dirtyRef,
  note,
  setNote,
  saving,
  save,
  view,
  setView,
}: EditorToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--panel)] px-3 py-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <input
          className={`${INPUT_CLS} w-[190px] max-w-full font-semibold`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Document title"
          placeholder="Title"
        />
        {!isChart && (
          <div className="tab-strip compact">
            {(
              [
                ["write", "Edit"],
                ["split", "Split"],
                ["preview", "Preview"],
              ] as const
            ).map(([v, lbl]) => (
              <button key={v} type="button" className={cn(view === v && "on")} onClick={() => setView(v)}>
                {lbl}
              </button>
            ))}
          </div>
        )}
        {dirty && <span className="lbl font-semibold text-[var(--warn-ink)]">Unsaved edits</span>}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          className={`${INPUT_CLS} w-[160px]`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Change note (optional)"
          aria-label="Change note"
        />
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            ifDiscardable(onCancel, () =>
              dirtyRef.current ? "You have unsaved edits to this document." : null,
            )
          }
        >
          <X size={13} />
          Cancel
        </Button>
        <Button size="sm" variant="accent" disabled={saving || !dirty} onClick={() => void save(false)}>
          <Save size={13} />
          {saving ? "Saving…" : `Save as v${(artifact.version ?? 1) + 1}`}
        </Button>
      </div>
    </div>
  );
}
