import { X } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useId, useState } from "react";

import { api, type Person } from "@/lib/api";

type PersonSearchFieldProps = {
  label: string;
  listId: string;
  find: string;
  setFind: Dispatch<SetStateAction<string>>;
  found: Person[] | null;
  setFound: Dispatch<SetStateAction<Person[] | null>>;
  at: number;
  setAt: Dispatch<SetStateAction<number>>;
  choose: (p: Person) => void;
};

function PersonSearchField({
  label,
  listId,
  find,
  setFind,
  found,
  setFound,
  at,
  setAt,
  choose,
}: PersonSearchFieldProps) {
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
    <PersonSearchField
      label={label}
      listId={listId}
      find={find}
      setFind={setFind}
      found={found}
      setFound={setFound}
      at={at}
      setAt={setAt}
      choose={choose}
    />
  );
}
