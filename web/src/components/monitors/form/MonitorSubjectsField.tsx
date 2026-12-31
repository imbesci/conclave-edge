import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Plus, Trash2 } from "lucide-react";
import type { RefObject } from "react";
import { FieldRow } from "../shared/SectionCard";
import type { FormState } from "./monitor-form-types";

type MonitorSubjectsFieldProps = {
  form: FormState;
  touch: (updater: Partial<FormState> | ((prev: FormState) => FormState)) => void;
  renamingRef: RefObject<string>;
  followRename: (field: "subject" | "figure", typed: string, otherNames: string[]) => void;
};

export function MonitorSubjectsField({ form, touch, renamingRef, followRename }: MonitorSubjectsFieldProps) {
  return (
    <FieldRow
      label="Subjects"
      hint="Add several companies, funds, or issuers to turn this into a watchlist."
      action={
        form.subjects.length < 20 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => touch((p) => ({ ...p, subjects: [...p.subjects, ""] }))}
          >
            <Plus size={12} /> Add subject
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-2">
        {form.subjects.map((sub, idx) => (
          <div key={idx} className="flex items-center gap-2 flex-wrap">
            <Input
              aria-label={`Subject ${idx + 1}`}
              value={sub}
              maxLength={120}
              placeholder={idx === 0 ? "Northwind Logistics" : "Harbor Utilities"}
              className="flex-[1_1_200px]"
              onFocus={() => {
                renamingRef.current = sub.trim();
              }}
              onChange={(e) => {
                const val = e.target.value;
                followRename(
                  "subject",
                  val,
                  form.subjects.filter((_, i) => i !== idx),
                );
                touch((p) => ({ ...p, subjects: p.subjects.map((x, i) => (i === idx ? val : x)) }));
              }}
            />
            {form.subjects.length > 1 && (
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove subject ${idx + 1}`}
                onClick={() => touch((p) => ({ ...p, subjects: p.subjects.filter((_, i) => i !== idx) }))}
              >
                <Trash2 size={13} />
              </Button>
            )}
          </div>
        ))}
      </div>
    </FieldRow>
  );
}
