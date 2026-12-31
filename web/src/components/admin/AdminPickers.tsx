import { ChevronDown, ChevronRight, Plus, Search, X } from "lucide-react";
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { api, type Person } from "@/lib/api";
import { type CatalogTool, toolInWords, type CatalogServer, type ToolChoices } from "@/lib/tool-choice";

export function useToolCatalog(key?: unknown): { servers: CatalogServer[] | null; failed: boolean } {
  const [state, setState] = useState<{ servers: CatalogServer[] | null; failed: boolean }>({
    servers: null,
    failed: false,
  });
  useEffect(() => {
    let current = true;
    api
      .toolCatalog()
      .then((servers) => current && setState({ servers, failed: false }))
      .catch(() => current && setState((s) => ({ ...s, failed: true })));
    return () => {
      current = false;
    };
  }, [key]);
  return state;
}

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

function PickSearch({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <div className="page-search pick-search">
      <Search size={14} />
      <input
        aria-label={label}
        placeholder={`${label}…`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
      />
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

function SomeBox({ some, ...input }: { some: boolean } & React.ComponentProps<"input">) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return <input ref={ref} type="checkbox" {...input} />;
}

type ToolChoiceListProps = {
  choices: ToolChoices;
  may: ((tool: string) => boolean) | undefined;
  disabled: boolean | undefined;
  q: string;
  shown: { s: CatalogServer; tools: CatalogTool[] }[];
  open: string[];
  setOpen: Dispatch<SetStateAction<string[]>>;
};

function ToolChoiceList({ choices, may, disabled, q, shown, open, setOpen }: ToolChoiceListProps) {
  return (
    <div className="row-list" data-testid="tool-picker">
      {shown.length === 0 && <div className="lbl px-3 py-2.5">No tool matches.</div>}
      {shown.map(({ s, tools }, i) => {
        const { whole, on } = choices.read(s);
        const total = s.tools.length;
        const all = whole || (total > 0 && on.length === total);
        const can = (tool: string) => !may || may(tool);
        const wholeOk = can(`${s.server_id}.*`);
        const offered = s.tools.map((t) => t.name).filter(can);
        const isOpen = total > 0 && (open.includes(s.server_id) || (q !== "" && tools.length < total));
        const toggleServer = () => {
          if (all) choices.write(s, { whole: false, on: [] });
          else if (wholeOk) choices.write(s, { whole: true, on: [] });
          else choices.write(s, { whole: false, on: [...new Set([...on, ...offered])] });
        };
        const toggleTool = (name: string) =>
          choices.write(s, {
            whole: false,
            on: on.includes(name) ? on.filter((t) => t !== name) : [...on, name],
          });
        return (
          <div key={s.server_id} className="pick-group">
            {i > 0 && !s.built_in && shown[i - 1]!.s.built_in && (
              <div className="pick-head lbl">Connectors</div>
            )}
            <div className="pick-row">
              <SomeBox
                aria-label={s.label}
                some={!all && on.length > 0}
                checked={all}
                disabled={disabled || (!all && !wholeOk && offered.every((t) => on.includes(t)))}
                onChange={toggleServer}
              />
              <button
                type="button"
                className="pick-open"
                disabled={total === 0}
                aria-expanded={total > 0 ? isOpen : undefined}
                onClick={() =>
                  setOpen((ids) =>
                    ids.includes(s.server_id) ? ids.filter((x) => x !== s.server_id) : [...ids, s.server_id],
                  )
                }
              >
                <span className="min-w-0 flex-1">
                  <span className="block">{s.label}</span>
                  {s.about && <span className="lbl block">{s.about}</span>}
                </span>
                <span className="lbl flex-none">
                  {all ? "All" : on.length ? `${on.length} of ${total}` : "Off"}
                </span>
                {total > 0 && (isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
              </button>
            </div>
            {isOpen && (
              <div className="pick-tools">
                {tools.map((t) => (
                  <label key={t.name} title={t.name}>
                    <input
                      type="checkbox"
                      checked={on.includes(t.name)}
                      disabled={disabled || (!on.includes(t.name) && !can(t.name))}
                      onChange={() => toggleTool(t.name)}
                    />
                    <span>{t.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ToolPicker({
  servers,
  choices,
  may,
  disabled,
}: {
  servers: CatalogServer[];
  choices: ToolChoices;
  may?: (tool: string) => boolean;
  disabled?: boolean;
}) {
  const [find, setFind] = useState("");
  const q = find.trim().toLowerCase();
  const hit = (...words: string[]) => words.some((w) => w.toLowerCase().includes(q));
  const shown = servers
    .map((s) => ({
      s,
      tools: !q || hit(s.label, s.server_id, s.about) ? s.tools : s.tools.filter((t) => hit(t.label, t.name)),
    }))
    .filter(({ s, tools }) => !q || tools.length > 0 || hit(s.label, s.server_id, s.about));
  const [open, setOpen] = useState<string[]>([]);
  return (
    <div className="flex flex-col gap-1.5">
      <PickSearch label="Find a tool" value={find} onChange={setFind} />
      {!disabled && !q && (
        <div className="flex gap-4">
          {!may && (
            <button type="button" className="link-btn" onClick={() => choices.setAll(true)}>
              Tick all
            </button>
          )}
          <button type="button" className="link-btn" onClick={() => choices.setAll(false)}>
            Untick all
          </button>
        </div>
      )}
      <ToolChoiceList
        choices={choices}
        may={may}
        disabled={disabled}
        q={q}
        shown={shown}
        open={open}
        setOpen={setOpen}
      />
      {choices.unknown.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="lbl">Also listed, but not found among the tools here:</span>
          {choices.unknown.map((entry) => (
            <span key={entry} className="chip">
              <code>{entry}</code>
              {!disabled && (
                <button
                  type="button"
                  className="icon-tiny"
                  aria-label={`Remove ${entry}`}
                  onClick={() => choices.forget(entry)}
                >
                  <X size={11} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function ToolSelect({
  servers,
  value,
  onChange,
  wholeServers = true,
  ...select
}: {
  servers: CatalogServer[];
  value: string;
  onChange: (tool: string) => void;
  wholeServers?: boolean;
} & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  const known = toolInWords(servers, value) !== null;
  return (
    <select {...select} value={value} onChange={(e) => onChange(e.target.value)}>
      {!value && (
        <option value="" disabled>
          Choose a tool
        </option>
      )}
      {value && !known && <option value={value}>{value}</option>}
      {servers
        .filter((s) => wholeServers || s.tools.length > 0)
        .map((s) => (
          <optgroup key={s.server_id} label={s.label}>
            {wholeServers && <option value={`${s.server_id}.*`}>{`${s.label}: every tool`}</option>}
            {s.tools.map((t) => (
              <option key={t.name} value={t.name}>
                {t.label}
              </option>
            ))}
          </optgroup>
        ))}
    </select>
  );
}

export function NumberSelect({
  presets,
  value,
  onChange,
  words,
  max,
  ...select
}: {
  presets: number[];
  value: string;
  onChange: (value: string) => void;
  words: (n: number) => string;
  max?: number;
} & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  const now = Number(value);
  const offered = presets.filter((n) => max === undefined || n <= max || n === now);
  const all = [...new Set(value.trim() && Number.isFinite(now) ? [...offered, now] : offered)].sort(
    (a, b) => a - b,
  );
  return (
    <select {...select} value={value} onChange={(e) => onChange(e.target.value)}>
      {all.map((n) => (
        <option key={n} value={String(n)}>
          {words(n)}
        </option>
      ))}
    </select>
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

export function PersonPick({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  const [known, setKnown] = useState<{ id: string; name: string } | null>(null);
  const name = known?.id === value ? known.name : "";
  const listId = useId();
  useEffect(() => {
    if (!value || name) return;
    let current = true;
    const as = (n: string) => {
      if (current) setKnown({ id: value, name: n });
    };
    api
      .peopleById([value])
      .then((ps) => as(ps[0]?.display_name ?? value))
      .catch(() => as(value));
    return () => {
      current = false;
    };
  }, [value, name]);
  const [find, setFind] = useState("");
  const q = find.trim();
  const [found, setFound] = useState<Person[] | null>(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!q) return void setFound(null);
    let current = true;
    const wait = setTimeout(() => {
      api
        .people(q)
        .then((ps) => {
          if (current) {
            setFound(ps.slice(0, 8));
            setAt(0);
          }
        })
        .catch(() => current && setFound([]));
    }, 180);
    return () => {
      current = false;
      clearTimeout(wait);
    };
  }, [q]);
  const choose = (p: Person) => {
    setKnown({ id: p.principal_id, name: p.display_name });
    setFind("");
    onChange(p.principal_id);
  };
  if (value) {
    return (
      <span className="chip self-center">
        <span>{name || "…"}</span>
        <button
          type="button"
          className="icon-tiny"
          aria-label={`Choose somebody other than ${name}`}
          onClick={() => onChange("")}
        >
          <X size={11} />
        </button>
      </span>
    );
  }
  return (
    <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-1">
      <input
        className="field-input"
        role="combobox"
        aria-label={label}
        aria-expanded={Boolean(found)}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        aria-activedescendant={found?.[at] ? `${listId}-${at}` : undefined}
        value={find}
        placeholder="Type a name"
        onChange={(e) => {
          setFind(e.target.value);
          setFound(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (found?.[at]) choose(found[at]!);
          } else if (found?.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setAt((at + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
          }
        }}
      />
      {found && (
        <div id={listId} role="listbox" aria-label={label} className="row-list pick-list">
          {found.length === 0 && <div className="lbl px-3 py-2.5">Nobody by that name.</div>}
          {found.map((p, i) => (
            <button
              key={p.principal_id}
              id={`${listId}-${i}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === at}
              className="pick-person"
              onClick={() => choose(p)}
            >
              {p.display_name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
