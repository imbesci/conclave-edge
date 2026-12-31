import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Plus, Trash2 } from "lucide-react";
import type { RefObject } from "react";
import { FieldRow } from "../shared/SectionCard";
import { nextKey } from "./monitor-form-helpers";
import type { FormState } from "./monitor-form-types";

type MonitorFiguresFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  renamingRef: RefObject<string>;
  followRename: (field: "subject" | "figure", typed: string, otherNames: string[]) => void;
};

export function MonitorFiguresField({ form, touch, renamingRef, followRename }: MonitorFiguresFieldProps) {
  return (
    <FieldRow
      label="Figures or facts to track"
      action={
        form.figures.length < 8 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              touch((p) => ({ ...p, figures: [...p.figures, { key: nextKey(), name: "", note: "" }] }))
            }
          >
            <Plus size={12} /> Add figure
          </Button>
        )
      }
    >
      {form.figures.length === 0 ? (
        <div className="text-xs text-[var(--muted-text)]">
          No figures — this monitor will only watch for new documents mentioning your subjects.
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {form.figures.map((fig, idx) => (
            <div key={fig.key} className="flex items-center gap-2 flex-wrap">
              <Input
                aria-label={`Figure ${idx + 1} name`}
                value={fig.name}
                maxLength={120}
                placeholder="Covenant headroom"
                className="flex-[1_1_170px]"
                onFocus={() => {
                  renamingRef.current = fig.name.trim();
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  followRename(
                    "figure",
                    val,
                    form.figures.filter((x) => x.key !== fig.key).map((x) => x.name),
                  );
                  touch((p) => ({
                    ...p,
                    figures: p.figures.map((x) => (x.key === fig.key ? { ...x, name: val } : x)),
                  }));
                }}
              />
              <Input
                aria-label={`Figure ${idx + 1} note`}
                value={fig.note}
                maxLength={300}
                placeholder="Optional note (facility, test, period)"
                className="flex-[1_1_190px]"
                onChange={(e) => {
                  const val = e.target.value;
                  touch((p) => ({
                    ...p,
                    figures: p.figures.map((x) => (x.key === fig.key ? { ...x, note: val } : x)),
                  }));
                }}
              />
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove figure ${idx + 1}`}
                onClick={() => touch((p) => ({ ...p, figures: p.figures.filter((x) => x.key !== fig.key) }))}
              >
                <Trash2 size={13} />
              </Button>
            </div>
          ))}
        </div>
      )}
    </FieldRow>
  );
}
