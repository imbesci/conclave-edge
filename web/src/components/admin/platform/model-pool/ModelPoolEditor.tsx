import { Plus } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

import type { ModelPoolProvider, PooledModel } from "@/lib/api";
import { baseModelProblem, bedrockIdProblem, hidesItsModel, isBedrockArn } from "@/lib/agents/bedrock";
import { Button } from "@/components/ui/Button";
import { AdminToggleChip } from "../../shared/AdminToggleChip";
import { EMPTY_DRAFT } from "./model-pool-editor-constants";
import { PoolModelList } from "./PoolModelList";
import { AddModelForm } from "./AddModelForm";

export const MAX_POOL_MODELS = 10;
export const POOL_PROVIDERS: { id: ModelPoolProvider; label: string; example: string }[] = [
  { id: "openrouter", label: "OpenRouter", example: "anthropic/claude-sonnet-4.5" },
  { id: "bedrock", label: "AWS Bedrock", example: "us.anthropic.claude-sonnet-4-6" },
];

export function poolIdProblem(provider: ModelPoolProvider, id: string, pool: PooledModel[]): string | null {
  if (!id) return provider === "bedrock" ? "Enter a model ID or ARN." : "Enter a model ID.";
  const wrong =
    provider === "bedrock"
      ? bedrockIdProblem(id)
      : /^[A-Za-z0-9._-]+\/[A-Za-z0-9._:/+-]{1,180}$/.test(id)
        ? null
        : "Use the form provider/model-name.";
  if (wrong) return wrong;
  if (pool.some((m) => m.id === id)) return "This model is already in the list.";
  if (pool.length >= MAX_POOL_MODELS) return `A provider can have at most ${MAX_POOL_MODELS} models.`;
  return null;
}

type ModelPoolEditorProps = {
  provider: ModelPoolProvider;
  onProvider?: (provider: ModelPoolProvider) => void;
  pool: PooledModel[];
  onChange: (pool: PooledModel[]) => void;
  lead: string;
  specialist: string;
  unavailable: string[];
  unpriced: string[];
  disabled: boolean;
};

function useModelPoolEditing(
  provider: ModelPoolProvider,
  pool: PooledModel[],
  onChange: (pool: PooledModel[]) => void,
) {
  const edit = (i: number, patch: Partial<PooledModel>) =>
    onChange(pool.map((m, n) => (n === i ? { ...m, ...patch } : m)));
  const move = (i: number, by: -1 | 1) => {
    const next = [...pool];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    onChange(next);
  };
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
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
    setAdding(false);
  };
  const addOnEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  };
  return { edit, move, draft, setDraft, adding, setAdding, problem, setProblem, add, addOnEnter };
}

type ModelPoolHeaderProps = {
  provider: ModelPoolProvider;
  onProvider: ((provider: ModelPoolProvider) => void) | undefined;
  pool: PooledModel[];
  setProblem: Dispatch<SetStateAction<string | null>>;
};

function ModelPoolHeader({ provider, onProvider, pool, setProblem }: ModelPoolHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      {onProvider ? (
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Models by provider">
          {POOL_PROVIDERS.map((p) => (
            <AdminToggleChip
              key={p.id}
              role="tab"
              ariaSelected={p.id === provider}
              selected={p.id === provider}
              onClick={() => {
                setProblem(null);
                onProvider(p.id);
              }}
            >
              {p.label}
            </AdminToggleChip>
          ))}
        </div>
      ) : (
        <strong className="text-[13px] font-semibold">
          {POOL_PROVIDERS.find((p) => p.id === provider)!.label}
        </strong>
      )}
      <span className="lbl">
        {pool.length} of {MAX_POOL_MODELS}
      </span>
    </div>
  );
}

type AddPoolModelButtonProps = {
  setAdding: Dispatch<SetStateAction<boolean>>;
  setProblem: Dispatch<SetStateAction<string | null>>;
};

function AddPoolModelButton({ setAdding, setProblem }: AddPoolModelButtonProps) {
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setProblem(null);
          setAdding(true);
        }}
      >
        <Plus size={13} />
        Add a model
      </Button>
    </div>
  );
}

export function ModelPoolEditor({
  provider,
  onProvider,
  pool,
  onChange,
  lead,
  specialist,
  unavailable,
  unpriced,
  disabled,
}: ModelPoolEditorProps) {
  const { example } = POOL_PROVIDERS.find((p) => p.id === provider)!;
  const full = pool.length >= MAX_POOL_MODELS;
  const { edit, move, draft, setDraft, adding, setAdding, problem, setProblem, add, addOnEnter } =
    useModelPoolEditing(provider, pool, onChange);
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2.5">
      <span className="lbl">
        People see the name and the description. Agents read the description too when they choose a model, so
        say what it is good for.
        {provider === "bedrock" && " On AWS, Conclave’s role must also be allowed to call the model."}
      </span>
      <ModelPoolHeader provider={provider} onProvider={onProvider} pool={pool} setProblem={setProblem} />

      {pool.length === 0 && <span className="lbl">No models yet for this provider.</span>}
      <PoolModelList
        pool={pool}
        onChange={onChange}
        lead={lead}
        specialist={specialist}
        unavailable={unavailable}
        unpriced={unpriced}
        disabled={disabled}
        edit={edit}
        move={move}
        editing={editing}
        setEditing={setEditing}
      />

      {!disabled &&
        (full ? (
          <span className="lbl">
            This provider has the most models it can have. Remove one to add another.
          </span>
        ) : !adding ? (
          <AddPoolModelButton setAdding={setAdding} setProblem={setProblem} />
        ) : (
          <AddModelForm
            provider={provider}
            example={example}
            draft={draft}
            setDraft={setDraft}
            setAdding={setAdding}
            setProblem={setProblem}
            add={add}
            addOnEnter={addOnEnter}
          />
        ))}
      {problem && (
        <span role="alert" className="lbl text-[var(--alert-ink)]">
          {problem}
        </span>
      )}
    </div>
  );
}
