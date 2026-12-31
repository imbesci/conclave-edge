import type { ToolChoices, CatalogServer, CatalogTool } from "@/lib/agents/tool-choice";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { useRef, useEffect, type Dispatch, type SetStateAction, useState } from "react";
import { PickSearch } from "./PickSearch";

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
