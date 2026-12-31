import { Plus, Trash2 } from "lucide-react";

import type { InputType } from "@/lib/calculators/engine/engine-types";
import type { ScenarioTableDoc } from "@/lib/calculators/scenario-types";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

import { CommitBox, Field, NumberBox, Problems, Select } from "../controls";
import { useBuilder } from "../context";
import { removeAt } from "../model/remove-item";
import { patchItem } from "../model/patch-item";
import { itemKey } from "../model/item-lookup";
import { TABLE_TYPES, type ItemRef } from "../model/model-types";
import { LabelBox } from "./LabelBox";
import { EditorFoot } from "./EditorFoot";
import { InputEditor } from "./InputEditor";
import { StepEditor } from "./StepEditor";

export function ItemEditor({ item }: { item: ItemRef }) {
  if (item.kind === "input") return <InputEditor index={item.index} />;
  if (item.kind === "table") return <TableEditor index={item.index} />;
  return <StepEditor index={item.index} />;
}

function TableEditor({ index }: { index: number }) {
  const b = useBuilder();
  const item: ItemRef = { kind: "table", index };
  const table = b.doc.tables?.[index];
  if (!table) return null;
  const set = (patch: Partial<ScenarioTableDoc>) => b.change((d) => patchItem(d, item, patch));
  const tidyKeys = (keys: (string | number)[]) =>
    keys.every((k) => String(k).trim() !== "" && Number.isFinite(Number(k)))
      ? keys.map(Number)
      : keys.map(String);
  const lastKey = table.keys[table.keys.length - 1];

  return (
    <div className="cb-editor" data-testid="builder-table-editor">
      <div className="grid grid-cols-[minmax(0,1fr)_170px] gap-2.5 max-sm:grid-cols-1">
        <Field label="Name">
          <LabelBox item={item} label={table.label} />
        </Field>
        <Field label="Values are">
          <Select<InputType> value={table.type} options={TABLE_TYPES} onChange={(type) => set({ type })} />
        </Field>
      </div>

      <div className="flex max-w-[460px] flex-col gap-1.5">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_32px] gap-2">
          <Input
            value={table.key_label ?? ""}
            maxLength={60}
            placeholder="Key"
            aria-label="Heading of the key column"
            className="!h-7 text-[12px] font-medium"
            onChange={(e) => set({ key_label: e.target.value || undefined })}
          />
          <span className="self-center text-[11.5px] font-medium text-[var(--muted-text)]">Value</span>
        </div>
        {table.keys.map((key, row) => (
          <div key={row} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_32px] gap-2">
            <CommitBox
              value={String(key)}
              aria-label={`Key ${row + 1}`}
              onCommit={(text) =>
                set({ keys: tidyKeys(table.keys.map((k, i) => (i === row ? text.trim() : k))) })
              }
            />
            <NumberBox
              value={table.values[row] ?? 0}
              aria-label={`Value ${row + 1}`}
              onChange={(v) =>
                v !== undefined && set({ values: table.values.map((x, i) => (i === row ? v : x)) })
              }
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Remove row ${row + 1}`}
              disabled={table.keys.length <= 1}
              onClick={() => set({ keys: removeAt(table.keys, row), values: removeAt(table.values, row) })}
            >
              <Trash2 size={13} />
            </Button>
          </div>
        ))}
        <button
          type="button"
          className="cb-link self-start"
          onClick={() =>
            set({
              keys: [
                ...table.keys,
                typeof lastKey === "number" ? lastKey + 100 : `Row ${table.keys.length + 1}`,
              ],
              values: [...table.values, table.values[table.values.length - 1] ?? 0],
            })
          }
        >
          <Plus size={12} className="inline -mt-px" /> Add row
        </button>
      </div>
      <p className="m-0 text-[12.5px] leading-snug text-[var(--muted-text)]">
        Read it in a formula with <code className="font-mono text-[12px]">lookup({table.name}, key)</code>.
        Number keys must go up row by row; a lookup takes the last row at or below the key. When the key is a
        percent or bps, write fractions: 0.5 for 50%, 0.025 for 250 bps.
      </p>

      <Problems items={b.issues.byItem.get(itemKey(item))} />
      <EditorFoot item={item} />
    </div>
  );
}
