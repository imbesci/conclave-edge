import { Check } from "lucide-react";

import type { GridColumn } from "@/lib/grids";
import { Button } from "../ui/primitives";
import type { CellAnswer } from "./use-cell-answer";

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
  const { editStated, setEditStated, editValue, setEditValue, editReason, setEditReason, editSource, setEditSource } = form;
  return (
    <form
      className="q-editor-card"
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
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <strong style={{ fontSize: 13 }}>Correct answer</strong>
        <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={!editStated}
            onChange={(e) => setEditStated(!e.target.checked)}
          />
          Not stated in document
        </label>
      </div>

      {editStated && (
        <div>
          <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
            Value{column.unit ? ` (${column.unit})` : ""}
          </label>
          {column.answer_type === "yes_no" ? (
            <div style={{ display: "flex", gap: 6 }}>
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
              className="grids-select"
              style={{ width: "100%" }}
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
              className="grids-input"
              type="date"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
            />
          ) : column.answer_type === "number" ? (
            <input
              className="grids-input"
              value={editValue}
              placeholder={`Enter number${column.unit ? ` in ${column.unit}` : ""}`}
              onChange={(e) => setEditValue(e.target.value)}
            />
          ) : (
            <textarea
              className="grids-textarea"
              rows={3}
              value={editValue}
              placeholder={
                column.answer_type === "list" ? "One item per line" : "Enter the corrected answer"
              }
              onChange={(e) => setEditValue(e.target.value)}
            />
          )}
        </div>
      )}

      {editSource && editStated && (
        <div className="lbl grid-correction-source">
          <span>
            From {editSource.page ? `page ${editSource.page}` : "the document"}: “{editSource.quote}”
          </span>
          <button type="button" className="link-btn" onClick={() => setEditSource(null)}>
            Remove
          </button>
        </div>
      )}

      <div>
        <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
          Why you changed it (optional)
        </label>
        <input
          className="grids-input"
          value={editReason}
          maxLength={500}
          placeholder="e.g. Amendment No. 2 raised the cap to 5.0x"
          onChange={(e) => setEditReason(e.target.value)}
        />
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" variant="accent" disabled={saving || (editStated && !editValue.trim())}>
          <Check size={12} /> {saving ? "Saving…" : "Save correction"}
        </Button>
      </div>
    </form>
  );
}
