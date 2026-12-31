import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import { PickSearch } from "./PickSearch";
import { Plus } from "lucide-react";

export function PickField({
  label,
  hint,
  right,
  children,
}: {
  label: string;
  hint?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={id} className="lbl">
          {label}
        </span>
        {right}
      </div>
      {children}
      {hint && <span className="lbl">{hint}</span>}
    </div>
  );
}
export type PickOption = {
  id: string;
  label: string;
  about?: ReactNode;
  locked?: string;
};
const SHOWN = 60;

export function PickList({
  label,
  options,
  value,
  onChange,
  disabled,
  empty = "Nothing to choose from.",
}: {
  label: string;
  options: PickOption[];
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  empty?: string;
}) {
  const [find, setFind] = useState("");
  const first = useRef(new Set(value));
  const q = find.trim().toLowerCase();
  const found = useMemo(
    () =>
      options
        .filter((o) => !q || o.label.toLowerCase().includes(q) || o.id.toLowerCase().includes(q))
        .sort((a, b) => Number(first.current.has(b.id)) - Number(first.current.has(a.id))),
    [options, q],
  );
  return (
    <div className="flex flex-col gap-1.5">
      {options.length > 8 && (
        <PickSearch label={`Find in ${label.toLowerCase()}`} value={find} onChange={setFind} />
      )}
      <div className="row-list pick-list" role="group" aria-label={label}>
        {found.length === 0 && <div className="lbl px-3 py-2.5">{q ? "Nothing matches." : empty}</div>}
        {found.slice(0, SHOWN).map((o) => (
          <label key={o.id} className="pick-row" title={o.locked}>
            <input
              type="checkbox"
              checked={value.includes(o.id)}
              disabled={disabled || Boolean(o.locked)}
              onChange={(e) =>
                onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))
              }
            />
            <span className="min-w-0 flex-1">
              <span className="block">{o.label}</span>
              {(o.locked || o.about) && <span className="lbl block">{o.locked ?? o.about}</span>}
            </span>
          </label>
        ))}
        {found.length > SHOWN && (
          <div className="lbl px-3 py-2.5">{found.length - SHOWN} more. Search to find them.</div>
        )}
      </div>
    </div>
  );
}
export type GroupOption = { group_id: string; display_name: string };
const groupName = (groups: GroupOption[], id: string) =>
  groups.find((g) => g.group_id === id)?.display_name ?? id;

export function admissionInWords(rule: string[][], groups: GroupOption[]): string {
  return rule
    .filter((all) => all.length > 0)
    .map((all) => {
      const names = all.map((g) => groupName(groups, g));
      if (names.length === 1) return names[0]!;
      const list = `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
      return names.length === 2 ? `both ${list}` : `all of ${list}`;
    })
    .join(", or ");
}

export function AdmissionPicker({
  rule,
  groups,
  onChange,
}: {
  rule: string[][];
  groups: GroupOption[];
  onChange: (rule: string[][]) => void;
}) {
  const lines = rule.length ? rule : [[]];
  const words = admissionInWords(rule, groups);
  return (
    <PickField label="Who can join" hint={words ? `Anybody in ${words}.` : "Tick at least one group."}>
      {lines.map((line, i) => (
        <PickField
          key={i}
          label={
            i === 0
              ? "People who are in every group you tick"
              : "Or people who are in every group you tick here"
          }
          right={
            lines.length > 1 && (
              <button
                type="button"
                className="link-btn"
                onClick={() => onChange(lines.filter((_, n) => n !== i))}
              >
                Remove
              </button>
            )
          }
        >
          <PickList
            label="Groups"
            value={line}
            onChange={(next) => onChange(lines.map((l, n) => (n === i ? next : l)))}
            empty="This division has no groups yet."
            options={[
              ...groups.map((g) => ({ id: g.group_id, label: g.display_name })),
              ...line
                .filter((id) => !groups.some((g) => g.group_id === id))
                .map((id) => ({ id, label: id, about: "No longer one of the division’s groups" })),
            ]}
          />
        </PickField>
      ))}
      {groups.length > 1 && lines.every((l) => l.length > 0) && (
        <button
          type="button"
          className="link-btn is-icon-link self-start"
          onClick={() => onChange([...lines, []])}
        >
          <Plus size={12} /> Another way in
        </button>
      )}
    </PickField>
  );
}
