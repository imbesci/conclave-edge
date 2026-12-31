import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { MAX_OTHER } from "@/lib/questions/question-form";
import { Check } from "lucide-react";
import type { ControlProps } from "./question-types";

export function Assumptions({ spec, form, onChange, inside, name }: ControlProps) {
  const list = spec.assumptions ?? [];
  const items = form.items ?? {};
  const set = (id: string, part: { keep?: boolean; correction?: string }) =>
    onChange({ items: { ...items, [id]: { ...items[id], ...part } } });
  return (
    <div className="q-options">
      {list.map((a) => (
        <fieldset key={a.id} className="q-assumption">
          <legend>
            {a.text}: {a.value}
          </legend>
          {a.source && <span className="q-note">Source: {a.source}</span>}
          <div className="q-inline">
            <label>
              <input
                type="radio"
                name={`${name}-${a.id}`}
                checked={items[a.id]?.keep === true}
                onChange={() => set(a.id, { keep: true })}
              />
              Correct
            </label>
            <label>
              <input
                type="radio"
                name={`${name}-${a.id}`}
                checked={items[a.id]?.keep === false}
                onChange={() => set(a.id, { keep: false })}
              />
              Not right
            </label>
          </div>
          {items[a.id]?.keep === false && (
            <Input
              aria-label={`What is right for “${a.text}”`}
              placeholder="What is right"
              maxLength={MAX_OTHER}
              value={items[a.id]?.correction ?? ""}
              onChange={(e) => set(a.id, { correction: e.target.value })}
            />
          )}
        </fieldset>
      ))}
      {inside && (
        <div className="q-buttons">
          <Button
            size="sm"
            onClick={() => onChange({ items: Object.fromEntries(list.map((a) => [a.id, { keep: true }])) })}
          >
            <Check size={13} /> All correct
          </Button>
        </div>
      )}
    </div>
  );
}
