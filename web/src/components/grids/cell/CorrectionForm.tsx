import { Check } from "lucide-react";

import type { GridColumn } from "@/lib/grids/grid-types";
import { Button } from "../../ui/Button";
import { GRID_INPUT, GRID_TEXTAREA } from "../shared/grid-styles";
import type { CellAnswer } from "./useCellAnswer";
import type { Dispatch, SetStateAction } from "react";

type CorrectionFieldsProps = {
  column: GridColumn;
  editValue: string;
  setEditValue: Dispatch<SetStateAction<string>>;
};

function CorrectionFields({ column, editValue, setEditValue }: CorrectionFieldsProps) {
  return (
    <div>
      <label className="lbl block mb-1">Value{column.unit ? ` (${column.unit})` : ""}</label>
      {column.answer_type === "yes_no" ? (
        <div className="flex gap-1.5">
          {["Yes", "No"].map((opt) => (
            <Button
              key={opt}
              size="sm"
              variant={editValue === opt ? "accent" : "outline"}
              onClick={() => setEditValue(opt)}
            >
              {opt}
            </Button>
          ))}
        </div>
      ) : column.answer_type === "choice" ? (
        <select
          className="grids-select !w-full !max-w-none"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
        >
          <option value="">Choose an option…</option>
          {column.options.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : column.answer_type === "date" ? (
        <input
          className={GRID_INPUT}
          type="date"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
        />
      ) : column.answer_type === "number" ? (
        <input
          className={GRID_INPUT}
          value={editValue}
          placeholder={`Enter number${column.unit ? ` in ${column.unit}` : ""}`}
          onChange={(e) => setEditValue(e.target.value)}
        />
      ) : (
        <textarea
          className={GRID_TEXTAREA}
          rows={3}
          value={editValue}
          placeholder={column.answer_type === "list" ? "One item per line" : "Enter the corrected answer"}
          onChange={(e) => setEditValue(e.target.value)}
        />
      )}
    </div>
  );
}

export function CorrectionForm({
  column,
  form,
  saving,
  onSave,
  onCancel,
}: {
  column: GridColumn;
  form: CellAnswer["form"];
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const {
    editStated,
    setEditStated,
    editValue,
    setEditValue,
    editReason,
    setEditReason,
    editSource,
    setEditSource,
  } = form;
  return (
    <form
      className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3 flex flex-col gap-2.5"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <strong className="text-[13px]">Correct answer</strong>
        <label className="lbl inline-flex items-center gap-[5px] cursor-pointer">
          <input type="checkbox" checked={!editStated} onChange={(e) => setEditStated(!e.target.checked)} />
          Not stated in document
        </label>
      </div>

      {editStated && <CorrectionFields column={column} editValue={editValue} setEditValue={setEditValue} />}

      {editSource && editStated && (
        <div className="lbl flex items-start justify-between gap-2.5 [overflow-wrap:anywhere]">
          <span>
            From {editSource.page ? `page ${editSource.page}` : "the document"}: “{editSource.quote}”
          </span>
          <button type="button" className="link-btn" onClick={() => setEditSource(null)}>
            Remove
          </button>
        </div>
      )}

      <div>
        <label className="lbl block mb-1">Why you changed it (optional)</label>
        <input
          className={GRID_INPUT}
          value={editReason}
          maxLength={500}
          placeholder="e.g. Amendment No. 2 raised the cap to 5.0x"
          onChange={(e) => setEditReason(e.target.value)}
        />
      </div>

      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          variant="accent"
          disabled={saving || (editStated && !editValue.trim())}
        >
          <Check size={12} /> {saving ? "Saving…" : "Save correction"}
        </Button>
      </div>
    </form>
  );
}
