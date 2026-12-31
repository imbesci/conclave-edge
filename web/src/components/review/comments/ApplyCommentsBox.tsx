import { ModeSelect } from "@/components/ui/ModeSelect";
import { Button } from "@/components/ui/Button";
import type { Dispatch, SetStateAction } from "react";
import { MAX_APPLY } from "./comments-constants";
import { useApplyComments } from "./hooks/useApplyComments";
import { useApplyTarget } from "./hooks/useApplyTarget";

type ApplyCommentsBoxProps = {
  mode: string;
  applyTarget: ReturnType<typeof useApplyTarget>;
  applyIds: string[];
  applyCount: number;
  setApplyOpen: Dispatch<SetStateAction<boolean>>;
  applyCommentsState: ReturnType<typeof useApplyComments>;
};
export function ApplyCommentsBox({
  mode,
  applyTarget,
  applyIds,
  applyCount,
  setApplyOpen,
  applyCommentsState,
}: ApplyCommentsBoxProps) {
  const { sourceDocs, selectedSourceId, setSelectedSourceId, canApplyToSource } = applyTarget;
  const { applyInstruction, setApplyInstruction, applyRole, setApplyRole, applying, applyError, startApply } =
    applyCommentsState;

  return (
    <div
      className="flex flex-col gap-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--accent-bg)] px-3 py-2.5"
      data-testid="apply-comments-box"
    >
      <div className="text-[12.5px] font-semibold">
        Apply {applyIds.length > MAX_APPLY ? `the first ${MAX_APPLY} of ${applyIds.length}` : applyCount} open
        comment
        {applyIds.length === 1 ? "" : "s"}
        {mode === "docx" ? " as Word tracked changes" : " as a new version"}
      </div>
      {applyIds.length > MAX_APPLY && (
        <div className="safe-note text-[12px]">
          Up to {MAX_APPLY} comments can be applied at a time. The other {applyIds.length - MAX_APPLY} stay
          open. Apply again for them.
        </div>
      )}
      {canApplyToSource && (
        <label className="lbl flex items-center gap-1.5">
          Apply to source document:
          <select
            className="version-select"
            value={selectedSourceId}
            onChange={(e) => setSelectedSourceId(e.target.value)}
          >
            {sourceDocs.map((d) => (
              <option key={d.artifact_id} value={d.artifact_id}>
                {d.title} (v{d.version}, {d.render_mode.toUpperCase()})
              </option>
            ))}
          </select>
        </label>
      )}
      <textarea
        rows={2}
        className="review-textarea"
        value={applyInstruction}
        onChange={(e) => setApplyInstruction(e.target.value)}
        placeholder="Optional instruction for the agent (e.g., keep tone concise)…"
      />
      {applyError && <div className="text-[12px] text-[var(--alert-ink)]">{applyError}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="lbl inline-flex items-center gap-1.5">
          Mode:
          <ModeSelect className="version-select" value={applyRole} onChange={setApplyRole} />
        </label>
        <div className="flex gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setApplyOpen(false)}>
            Cancel
          </Button>
          <Button size="sm" variant="accent" disabled={applying} onClick={() => void startApply()}>
            {applying ? "Starting…" : "Apply now"}
          </Button>
        </div>
      </div>
    </div>
  );
}
