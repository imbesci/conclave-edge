import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { PooledModel } from "@/lib/api";
import { hidesItsModel } from "@/lib/agents/bedrock";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { BASE_LABEL, BASE_EXAMPLE } from "./model-pool-editor-constants";
import { PoolField } from "./PoolField";

type PoolModelListProps = {
  pool: PooledModel[];
  onChange: (pool: PooledModel[]) => void;
  lead: string;
  specialist: string;
  unavailable: string[];
  unpriced: string[];
  disabled: boolean;
  edit: (i: number, patch: Partial<PooledModel>) => void;
  move: (i: number, by: -1 | 1) => void;
  editing: string | null;
  setEditing: Dispatch<SetStateAction<string | null>>;
};
type PoolModelDetailsProps = {
  pool: PooledModel[];
  onChange: (pool: PooledModel[]) => void;
  lead: string;
  specialist: string;
  unavailable: string[];
  unpriced: string[];
  disabled: boolean;
  move: (i: number, by: -1 | 1) => void;
  editing: string | null;
  setEditing: Dispatch<SetStateAction<string | null>>;
  m: PooledModel;
  i: number;
  inUse: boolean;
};

function PoolModelDetails({
  pool,
  onChange,
  lead,
  specialist,
  unavailable,
  unpriced,
  disabled,
  move,
  editing,
  setEditing,
  m,
  i,
  inUse,
}: PoolModelDetailsProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <strong className="text-[13px] font-semibold">{m.name || m.id}</strong>
      {m.id === lead && <Badge variant="accent">Main model</Badge>}
      {m.id === specialist && <Badge variant="secondary">Helper model</Badge>}
      {unavailable.includes(m.id) && <Badge variant="destructive">Can't run here</Badge>}
      {unpriced.includes(m.id) && <Badge variant="warning">Price unknown</Badge>}
      {!disabled && (
        <span className="ml-auto flex shrink-0 gap-0.5">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Edit ${m.name}`}
            aria-expanded={editing === m.id}
            onClick={() => setEditing(editing === m.id ? null : m.id)}
          >
            <Pencil size={13} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Move ${m.name} up`}
            disabled={i === 0}
            onClick={() => move(i, -1)}
          >
            <ArrowUp size={13} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Move ${m.name} down`}
            disabled={i === pool.length - 1}
            onClick={() => move(i, 1)}
          >
            <ArrowDown size={13} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${m.name}`}
            disabled={inUse}
            title={inUse ? "In use as the main or helper model. Choose another there first." : undefined}
            onClick={() => onChange(pool.filter((x) => x.id !== m.id))}
          >
            <Trash2 size={13} />
          </Button>
        </span>
      )}
    </div>
  );
}

export function PoolModelList({
  pool,
  onChange,
  lead,
  specialist,
  unavailable,
  unpriced,
  disabled,
  edit,
  move,
  editing,
  setEditing,
}: PoolModelListProps) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Models">
      {pool.map((m, i) => {
        const inUse = m.id === lead || m.id === specialist;
        return (
          <li
            key={m.id}
            className="flex flex-col gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-2"
          >
            <PoolModelDetails
              pool={pool}
              onChange={onChange}
              lead={lead}
              specialist={specialist}
              unavailable={unavailable}
              unpriced={unpriced}
              disabled={disabled}
              move={move}
              editing={editing}
              setEditing={setEditing}
              m={m}
              i={i}
              inUse={inUse}
            />
            {editing !== m.id && m.note && <span className="text-[12.5px] text-[var(--soft)]">{m.note}</span>}
            <code className="min-w-0 break-all text-[11.5px] text-[var(--muted-text)]">{m.id}</code>
            {unpriced.includes(m.id) && (
              <span className="lbl">
                Conclave has no price for this model, so its spend is counted at a high rate and reaches a cap
                sooner.
                {hidesItsModel(m.id) && " Check that the base model ID is right."}
              </span>
            )}
            {editing === m.id && (
              <div className="flex flex-wrap gap-1.5">
                <PoolField
                  label="Friendly name"
                  of={m.id}
                  className="flex-[1_1_150px]"
                  maxLength={80}
                  disabled={disabled}
                  value={m.name}
                  onChange={(e) => edit(i, { name: e.target.value })}
                />
                <PoolField
                  label="Description"
                  of={m.id}
                  className="flex-[3_1_260px]"
                  maxLength={200}
                  disabled={disabled}
                  value={m.note}
                  onChange={(e) => edit(i, { note: e.target.value })}
                  placeholder="Good for quick lookups. Fast and cheap."
                />
                {hidesItsModel(m.id) && (
                  <PoolField
                    label={BASE_LABEL}
                    of={m.id}
                    className="flex-[2_1_220px]"
                    maxLength={200}
                    disabled={disabled}
                    value={m.base_model ?? ""}
                    onChange={(e) => edit(i, { base_model: e.target.value })}
                    placeholder={BASE_EXAMPLE}
                  />
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
