import { useSourceForm } from "./hooks/useSourceForm";

type SourceScopeFieldsProps = {
  isPlatformAdmin: boolean;
  sourceForm: ReturnType<typeof useSourceForm>;
};

export function SourceScopeFields({ isPlatformAdmin, sourceForm }: SourceScopeFieldsProps) {
  const { srcForm, setSrcForm, selectableSourceDivisions, selectableSourceSpaces } = sourceForm;

  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Division Scope</span>
        <select
          value={srcForm.division_id}
          onChange={(e) => setSrcForm((f) => ({ ...f, division_id: e.target.value, allowed_spaces: [] }))}
        >
          {isPlatformAdmin && <option value="">Firm-wide (all divisions)</option>}
          {selectableSourceDivisions.map((d) => (
            <option key={d} value={d}>
              Division: {d}
            </option>
          ))}
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Restrict to Rooms (optional)</span>
        <div
          style={{
            maxHeight: 90,
            overflowY: "auto",
            border: "1px solid var(--line)",
            borderRadius: 8,
            padding: "6px 8px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          {selectableSourceSpaces.length === 0 ? (
            <span className="lbl" style={{ fontSize: 11.5 }}>
              All rooms in selected division
            </span>
          ) : (
            selectableSourceSpaces.map((sp) => (
              <label
                key={sp.space_id}
                style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}
              >
                <input
                  type="checkbox"
                  checked={srcForm.allowed_spaces.includes(sp.space_id)}
                  onChange={(e) =>
                    setSrcForm((f) => ({
                      ...f,
                      allowed_spaces: e.target.checked
                        ? [...f.allowed_spaces, sp.space_id]
                        : f.allowed_spaces.filter((id) => id !== sp.space_id),
                    }))
                  }
                />
                <span>{sp.name}</span>
              </label>
            ))
          )}
        </div>
      </label>
    </div>
  );
}
