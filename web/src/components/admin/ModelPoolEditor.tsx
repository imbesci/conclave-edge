import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import type { ModelPoolProvider, PooledModel } from "@/lib/api";
import { Badge, Button } from "../ui/primitives";
import { AdminFieldset, AdminToggleChip } from "./AdminPrimitives";

export const MAX_POOL_MODELS = 10;
export const POOL_PROVIDERS: { id: ModelPoolProvider; label: string; example: string }[] = [
  { id: "openrouter", label: "OpenRouter", example: "anthropic/claude-sonnet-4.5" },
  { id: "bedrock", label: "AWS Bedrock", example: "us.anthropic.claude-sonnet-4-6" },
];

const INPUT_CLS =
  "h-[32px] min-w-0 rounded-md border border-[var(--input)] bg-[var(--card)] px-2.5 text-[12.5px] text-[var(--text)]";

/** Why this model can't be added, or null. The server checks the same things. */
export function poolIdProblem(provider: ModelPoolProvider, id: string, pool: PooledModel[]): string | null {
  if (!id) return "Enter a model ID.";
  if (provider === "openrouter" && !/^[A-Za-z0-9._-]+\/[A-Za-z0-9._:/+-]{1,180}$/.test(id)) return "Use the form provider/model-name.";
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,199}$/.test(id)) return "A model ID can't contain spaces or special characters.";
  if (pool.some((m) => m.id === id)) return "This model is already in the list.";
  if (pool.length >= MAX_POOL_MODELS) return `A provider can have at most ${MAX_POOL_MODELS} models.`;
  return null;
}

type ModelPoolEditorProps = {
  provider: ModelPoolProvider;
  onProvider: (provider: ModelPoolProvider) => void;
  pool: PooledModel[];
  onChange: (pool: PooledModel[]) => void;
  lead: string;
  specialist: string;
  /** Ids the server says it can't call. */
  unavailable: string[];
  disabled: boolean;
};

/** The models people and agents may use on one provider, in the order the pickers show them. */
export function ModelPoolEditor({ provider, onProvider, pool, onChange, lead, specialist, unavailable, disabled }: ModelPoolEditorProps) {
  const [draft, setDraft] = useState({ id: "", name: "", note: "" });
  const [problem, setProblem] = useState<string | null>(null);
  const { example } = POOL_PROVIDERS.find((p) => p.id === provider)!;
  const full = pool.length >= MAX_POOL_MODELS;

  const edit = (i: number, patch: Partial<PooledModel>) => onChange(pool.map((m, n) => (n === i ? { ...m, ...patch } : m)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...pool];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };
  const add = () => {
    const id = draft.id.trim();
    const wrong = poolIdProblem(provider, id, pool);
    setProblem(wrong);
    if (wrong) return;
    onChange([...pool, { id, name: draft.name.trim() || id.split("/").pop()!.slice(0, 80), note: draft.note.trim() }]);
    setDraft({ id: "", name: "", note: "" });
  };
  const addOnEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); add(); }
  };

  return (
    <AdminFieldset title="Enabled models" action={<span className="lbl">{pool.length} of {MAX_POOL_MODELS}</span>}>
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Enabled models by provider">
        {POOL_PROVIDERS.map((p) => (
          <AdminToggleChip key={p.id} role="tab" ariaSelected={p.id === provider} selected={p.id === provider} onClick={() => { setProblem(null); onProvider(p.id); }}>
            {p.label}
          </AdminToggleChip>
        ))}
      </div>
      <span className="lbl">
        Only these models can be picked. The note says what a model is good for and how fast and expensive it is; the agent reads it
        when it chooses a model. A default model can't be removed until you choose another default.
        {provider === "bedrock" && " A Bedrock model this version of Conclave can't call won't show up in the pickers. After you save, it is marked here."}
      </span>

      {pool.length === 0 && <span className="lbl">No models enabled for this provider.</span>}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Enabled models">
        {pool.map((m, i) => {
          const inUse = m.id === lead || m.id === specialist;
          return (
            <li key={m.id} className="flex flex-col gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <code className="min-w-0 break-all text-[11.5px] text-[var(--soft)]">{m.id}</code>
                {m.id === lead && <Badge variant="accent">Lead default</Badge>}
                {m.id === specialist && <Badge variant="secondary">Specialist default</Badge>}
                {unavailable.includes(m.id) && <Badge variant="destructive">Can't run here</Badge>}
                {!disabled && (
                  <span className="ml-auto flex shrink-0 gap-0.5">
                    <Button size="sm" variant="ghost" aria-label={`Move ${m.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></Button>
                    <Button size="sm" variant="ghost" aria-label={`Move ${m.name} down`} disabled={i === pool.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></Button>
                    <Button size="sm" variant="ghost" aria-label={`Remove ${m.name}`} disabled={inUse} onClick={() => onChange(pool.filter((x) => x.id !== m.id))}><Trash2 size={13} /></Button>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <input aria-label={`Name of ${m.id}`} className={`${INPUT_CLS} flex-[1_1_150px]`} maxLength={80} disabled={disabled} value={m.name} onChange={(e) => edit(i, { name: e.target.value })} />
                <input aria-label={`Note for ${m.id}`} className={`${INPUT_CLS} flex-[3_1_260px]`} maxLength={200} disabled={disabled} value={m.note} onChange={(e) => edit(i, { note: e.target.value })} placeholder="Good for quick lookups. Fast and cheap." />
              </div>
            </li>
          );
        })}
      </ul>

      {!disabled && (full ? (
        <span className="lbl">This provider has the most models it can have. Remove one to add another.</span>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <input aria-label="New model ID" className={`${INPUT_CLS} flex-[2_1_200px] font-mono`} maxLength={200} value={draft.id} onChange={(e) => { setProblem(null); setDraft({ ...draft, id: e.target.value }); }} onKeyDown={addOnEnter} placeholder={example} />
          <input aria-label="New model name" className={`${INPUT_CLS} flex-[1_1_130px]`} maxLength={80} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={addOnEnter} placeholder="Name" />
          <input aria-label="New model note" className={`${INPUT_CLS} flex-[3_1_200px]`} maxLength={200} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} onKeyDown={addOnEnter} placeholder="What it is good for, speed and cost" />
          <Button size="sm" variant="outline" onClick={add}><Plus size={13} />Add model</Button>
        </div>
      ))}
      {problem && <span role="alert" className="lbl text-[var(--alert-ink)]">{problem}</span>}
    </AdminFieldset>
  );
}
