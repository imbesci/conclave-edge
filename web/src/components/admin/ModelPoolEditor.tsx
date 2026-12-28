import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import type { ModelPoolProvider, PooledModel } from "@/lib/api";
import { baseModelProblem, bedrockIdProblem, hidesItsModel, isBedrockArn } from "@/lib/bedrock";
import { Badge, Button } from "../ui/primitives";
import { AdminFieldset, AdminToggleChip } from "./AdminPrimitives";

export const MAX_POOL_MODELS = 10;
export const POOL_PROVIDERS: { id: ModelPoolProvider; label: string; example: string }[] = [
  { id: "openrouter", label: "OpenRouter", example: "anthropic/claude-sonnet-4.5" },
  { id: "bedrock", label: "AWS Bedrock", example: "us.anthropic.claude-sonnet-4-6" },
];

const BASE_LABEL = "Base model ID";
const BASE_EXAMPLE = "anthropic.claude-sonnet-4-6";
const INPUT_CLS =
  "h-[32px] min-w-0 rounded-md border border-[var(--input)] bg-[var(--card)] px-2.5 text-[12.5px] text-[var(--text)]";

/** Why this model can't be added, or null. The server checks the same things. */
export function poolIdProblem(provider: ModelPoolProvider, id: string, pool: PooledModel[]): string | null {
  if (!id) return provider === "bedrock" ? "Enter a model ID or ARN." : "Enter a model ID.";
  const wrong =
    provider === "bedrock" ? bedrockIdProblem(id)
    : /^[A-Za-z0-9._-]+\/[A-Za-z0-9._:/+-]{1,180}$/.test(id) ? null
    : "Use the form provider/model-name.";
  if (wrong) return wrong;
  if (pool.some((m) => m.id === id)) return "This model is already in the list.";
  if (pool.length >= MAX_POOL_MODELS) return `A provider can have at most ${MAX_POOL_MODELS} models.`;
  return null;
}

/** A field with its label above it. `of` says which model it belongs to, for people who can't see the row. */
function PoolField({ label, of, className, ...input }: { label: string; of?: string } & React.ComponentProps<"input">) {
  return (
    <label className={`flex min-w-0 flex-col gap-0.5 ${className ?? ""}`}>
      <span className="lbl">{label}</span>
      <input aria-label={of ? `${label} of ${of}` : label} className={`${INPUT_CLS} w-full`} {...input} />
    </label>
  );
}

const EMPTY_DRAFT = { id: "", name: "", note: "", base_model: "" };

type ModelPoolEditorProps = {
  provider: ModelPoolProvider;
  onProvider: (provider: ModelPoolProvider) => void;
  pool: PooledModel[];
  onChange: (pool: PooledModel[]) => void;
  lead: string;
  specialist: string;
  /** Ids the server says are malformed. */
  unavailable: string[];
  /** Ids the server knows no price for. */
  unpriced: string[];
  disabled: boolean;
};

/** The models people and agents may use on one provider, in the order the pickers show them. */
export function ModelPoolEditor({ provider, onProvider, pool, onChange, lead, specialist, unavailable, unpriced, disabled }: ModelPoolEditorProps) {
  const [draft, setDraft] = useState(EMPTY_DRAFT);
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
    const name = draft.name.trim();
    const base = hidesItsModel(id) ? draft.base_model.trim() : "";
    const wrong =
      poolIdProblem(provider, id, pool) ??
      (!name && isBedrockArn(id) ? "Give this ARN a friendly name: people pick it by that." : null) ??
      baseModelProblem(id, base);
    setProblem(wrong);
    if (wrong) return;
    const model = { id, name: name || id.split("/").pop()!.slice(0, 80), note: draft.note.trim() };
    onChange([...pool, base ? { ...model, base_model: base } : model]);
    setDraft(EMPTY_DRAFT);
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
        People can pick only these models, and only those of the provider in use. They see the friendly name and the description.
        Say in the description what the model is good for and how fast and expensive it is: the agent reads it too when it chooses a
        model. A default model can't be removed until you choose another default.
        {provider === "bedrock" && " On AWS, Conclave's role must also be allowed to call the model."}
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
                {unpriced.includes(m.id) && <Badge variant="warning">Price unknown</Badge>}
                {!disabled && (
                  <span className="ml-auto flex shrink-0 gap-0.5">
                    <Button size="sm" variant="ghost" aria-label={`Move ${m.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} /></Button>
                    <Button size="sm" variant="ghost" aria-label={`Move ${m.name} down`} disabled={i === pool.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></Button>
                    <Button size="sm" variant="ghost" aria-label={`Remove ${m.name}`} disabled={inUse} onClick={() => onChange(pool.filter((x) => x.id !== m.id))}><Trash2 size={13} /></Button>
                  </span>
                )}
              </div>
              {unpriced.includes(m.id) && (
                <span className="lbl">
                  Conclave has no price for this model, so its spend is counted at a high rate and reaches a cap sooner.
                  {hidesItsModel(m.id) && " Check that the base model ID is right."}
                </span>
              )}
              <div className="flex flex-wrap gap-1.5">
                <PoolField label="Friendly name" of={m.id} className="flex-[1_1_150px]" maxLength={80} disabled={disabled} value={m.name} onChange={(e) => edit(i, { name: e.target.value })} />
                <PoolField label="Description" of={m.id} className="flex-[3_1_260px]" maxLength={200} disabled={disabled} value={m.note} onChange={(e) => edit(i, { note: e.target.value })} placeholder="Good for quick lookups. Fast and cheap." />
                {hidesItsModel(m.id) && (
                  <PoolField label={BASE_LABEL} of={m.id} className="flex-[2_1_220px]" maxLength={200} disabled={disabled} value={m.base_model ?? ""} onChange={(e) => edit(i, { base_model: e.target.value })} placeholder={BASE_EXAMPLE} />
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {!disabled && (full ? (
        <span className="lbl">This provider has the most models it can have. Remove one to add another.</span>
      ) : (
        <div className="flex flex-wrap items-end gap-1.5" role="group" aria-label="Add a model">
          <PoolField label={provider === "bedrock" ? "Model ID or ARN" : "Model ID"} className="flex-[2_1_220px]" maxLength={200} value={draft.id} onChange={(e) => { setProblem(null); setDraft({ ...draft, id: e.target.value }); }} onKeyDown={addOnEnter} placeholder={example} />
          <PoolField label="Friendly name" className="flex-[1_1_130px]" maxLength={80} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={addOnEnter} placeholder="Claude Sonnet" />
          <PoolField label="Description" className="flex-[3_1_200px]" maxLength={200} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} onKeyDown={addOnEnter} placeholder="What it is good for, speed and cost" />
          {provider === "bedrock" && hidesItsModel(draft.id.trim()) && (
            <PoolField label={BASE_LABEL} className="flex-[2_1_220px]" maxLength={200} value={draft.base_model} onChange={(e) => setDraft({ ...draft, base_model: e.target.value })} onKeyDown={addOnEnter} placeholder={BASE_EXAMPLE} />
          )}
          <Button size="sm" variant="outline" onClick={add}><Plus size={13} />Add model</Button>
          {provider === "bedrock" && hidesItsModel(draft.id.trim()) && (
            <span className="lbl basis-full">
              This ARN doesn't say which model it runs. Enter the base model, so Conclave knows its limits and its cost.
            </span>
          )}
        </div>
      ))}
      {problem && <span role="alert" className="lbl text-[var(--alert-ink)]">{problem}</span>}
    </AdminFieldset>
  );
}
