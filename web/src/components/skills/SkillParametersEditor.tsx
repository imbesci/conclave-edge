import { Plus, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Button } from "../ui/Button";
import { EMPTY_FORM } from "./skills-constants";

type SkillParametersEditorProps = {
  form: typeof EMPTY_FORM;
  setForm: Dispatch<SetStateAction<typeof EMPTY_FORM>>;
  addParam: () => void;
};

export function SkillParametersEditor({ form, setForm, addParam }: SkillParametersEditorProps) {
  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 6,
        }}
      >
        <span className="lbl">Typed parameters ({form.parameters.length})</span>
        <Button size="sm" variant="outline" onClick={addParam}>
          <Plus size={12} /> Add parameter
        </Button>
      </div>
      {form.parameters.map((p, idx) => (
        <div key={idx} className="param-builder-row">
          <input
            value={p.name}
            placeholder="key (e.g. ticker)"
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                parameters: f.parameters.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
              }))
            }
          />
          <input
            value={p.label}
            placeholder="Label"
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                parameters: f.parameters.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
              }))
            }
          />
          <select
            value={p.type}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                parameters: f.parameters.map((x, i) =>
                  i === idx ? { ...x, type: e.target.value as any } : x,
                ),
              }))
            }
          >
            <option value="text">text</option>
            <option value="number">number</option>
            <option value="select">select</option>
          </select>
          <label className="lbl" style={{ display: "inline-flex", gap: 4 }}>
            <input
              type="checkbox"
              checked={Boolean(p.required)}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  parameters: f.parameters.map((x, i) =>
                    i === idx ? { ...x, required: e.target.checked } : x,
                  ),
                }))
              }
            />
            Req
          </label>
          <button
            type="button"
            className="icon-tiny"
            onClick={() =>
              setForm((f) => ({
                ...f,
                parameters: f.parameters.filter((_, i) => i !== idx),
              }))
            }
          >
            <Trash2 size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
