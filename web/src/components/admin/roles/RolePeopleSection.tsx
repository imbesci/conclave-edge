import { Avatar } from "@/components/ui/Avatar";
import type { AccessRole } from "@/lib/account/access";
import type { Division, Person } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Search, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { FIRM } from "./roles-constants";

type RolePeopleSectionProps = {
  me: string;
  role: AccessRole;
  divisions: Division[];
  oneDivision: boolean;
  setScope: Dispatch<SetStateAction<string>>;
  chosen: string;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  found: Person[];
  at: number;
  setAt: Dispatch<SetStateAction<number>>;
  divisionName: (id: string) => string;
  busy: boolean;
  give: (p: Person) => void;
  take: (m: AccessRole["members"][number]) => Promise<void>;
};
type RolePersonRowProps = {
  role: AccessRole;
  divisions: Division[];
  oneDivision: boolean;
  setScope: Dispatch<SetStateAction<string>>;
  chosen: string;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  found: Person[];
  at: number;
  setAt: Dispatch<SetStateAction<number>>;
  busy: boolean;
  give: (p: Person) => void;
};

function RolePersonRow({
  role,
  divisions,
  oneDivision,
  setScope,
  chosen,
  query,
  setQuery,
  found,
  at,
  setAt,
  busy,
  give,
}: RolePersonRowProps) {
  return (
    <div className="list-row flex items-center gap-2 !py-2 max-[520px]:flex-wrap">
      <div
        className="page-search flex-1 max-[520px]:max-w-none max-[520px]:flex-[1_0_100%]"
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setQuery("")}
      >
        <Search size={14} />
        <input
          role="combobox"
          aria-expanded={found.length > 0}
          aria-controls="role-found"
          aria-label={`Give ${role.name} to`}
          placeholder="Add someone…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
            else if (e.key === "Enter" && found[at]) give(found[at]!);
            else if (e.key === "ArrowDown") setAt((i) => Math.min(i + 1, found.length - 1));
            else if (e.key === "ArrowUp") setAt((i) => Math.max(i - 1, 0));
            else return;
            e.preventDefault();
          }}
        />
        {found.length > 0 && (
          <div
            className="absolute left-0 right-0 top-[calc(100%+4px)] z-20 rounded-[10px] border border-[var(--line)] bg-[var(--popover)] p-1 shadow-[var(--shadow-float)]"
            id="role-found"
            role="listbox"
          >
            {found.map((p, i) => {
              const has = role.members.some(
                (m) => m.principal_id === p.principal_id && m.scope_id === chosen,
              );
              return (
                <button
                  key={p.principal_id}
                  type="button"
                  role="option"
                  aria-selected={i === at}
                  className={cn(
                    "flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-[7px] border-0 bg-transparent px-2 text-left text-[13px] text-[var(--text)] disabled:cursor-default disabled:opacity-55",
                    i === at && "bg-[var(--hover)]",
                  )}
                  disabled={has || busy}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setAt(i)}
                  onClick={() => give(p)}
                >
                  <Avatar pid={p.principal_id} name={p.display_name} />
                  <span className="truncate">{p.display_name}</span>
                  {has && <span className="lbl ml-auto">Has it</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {!role.firm_only && (
        <select aria-label="Where it applies" value={chosen} onChange={(e) => setScope(e.target.value)}>
          {!oneDivision && <option value={FIRM}>Whole firm</option>}
          {divisions.map((d) => (
            <option key={d.division_id} value={d.division_id}>
              {d.display_name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export function RolePeopleSection({
  me,
  role,
  divisions,
  oneDivision,
  setScope,
  chosen,
  query,
  setQuery,
  found,
  at,
  setAt,
  divisionName,
  busy,
  give,
  take,
}: RolePeopleSectionProps) {
  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <h3 className="page-sec-title">People</h3>
      </div>
      <div className="row-list">
        {role.members.map((m) => (
          <div
            key={`${m.principal_id} ${m.scope_id}`}
            className="list-row grid min-h-[44px] grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2.5 !py-1.5 text-[13px]"
          >
            <Avatar pid={m.principal_id} name={m.display_name} />
            <span className="truncate">
              {m.display_name}
              {m.principal_id === me && <span className="lbl"> (you)</span>}
            </span>
            <span className="lbl">{m.scope_id === FIRM ? "Whole firm" : divisionName(m.scope_id)}</span>
            {role.can_give && (
              <button
                type="button"
                className="icon-tiny"
                title="Take away"
                aria-label={`Take ${role.name} from ${m.display_name}`}
                disabled={busy}
                onClick={() => void take(m)}
              >
                <X size={14} />
              </button>
            )}
          </div>
        ))}
        {!role.members.length && !role.can_give && <div className="list-row lbl">Nobody has this role.</div>}
        {role.can_give && (
          <RolePersonRow
            role={role}
            divisions={divisions}
            oneDivision={oneDivision}
            setScope={setScope}
            chosen={chosen}
            query={query}
            setQuery={setQuery}
            found={found}
            at={at}
            setAt={setAt}
            busy={busy}
            give={give}
          />
        )}
      </div>
    </section>
  );
}
