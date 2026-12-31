import { Button } from "@/components/ui/Button";
import type { ModelPoolProvider } from "@/lib/api";
import { hidesItsModel } from "@/lib/agents/bedrock";
import type { Dispatch, SetStateAction } from "react";
import { BASE_LABEL, BASE_EXAMPLE, EMPTY_DRAFT } from "./model-pool-editor-constants";
import { PoolField } from "./PoolField";

type AddModelFormProps = {
  provider: ModelPoolProvider;
  example: string;
  draft: { id: string; name: string; note: string; base_model: string };
  setDraft: Dispatch<SetStateAction<{ id: string; name: string; note: string; base_model: string }>>;
  setAdding: Dispatch<SetStateAction<boolean>>;
  setProblem: Dispatch<SetStateAction<string | null>>;
  add: () => void;
  addOnEnter: (e: React.KeyboardEvent) => void;
};
export function AddModelForm({
  provider,
  example,
  draft,
  setDraft,
  setAdding,
  setProblem,
  add,
  addOnEnter,
}: AddModelFormProps) {
  return (
    <div className="flex flex-wrap items-end gap-1.5" role="group" aria-label="Add a model">
      <PoolField
        label={provider === "bedrock" ? "Model ID or ARN" : "Model ID"}
        className="flex-[2_1_220px]"
        maxLength={200}
        value={draft.id}
        onChange={(e) => {
          setProblem(null);
          setDraft({ ...draft, id: e.target.value });
        }}
        onKeyDown={addOnEnter}
        placeholder={example}
      />
      <PoolField
        label="Friendly name"
        className="flex-[1_1_130px]"
        maxLength={80}
        value={draft.name}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        onKeyDown={addOnEnter}
        placeholder="Claude Sonnet"
      />
      <PoolField
        label="Description"
        className="flex-[3_1_200px]"
        maxLength={200}
        value={draft.note}
        onChange={(e) => setDraft({ ...draft, note: e.target.value })}
        onKeyDown={addOnEnter}
        placeholder="What it is good for, speed and cost"
      />
      {provider === "bedrock" && hidesItsModel(draft.id.trim()) && (
        <PoolField
          label={BASE_LABEL}
          className="flex-[2_1_220px]"
          maxLength={200}
          value={draft.base_model}
          onChange={(e) => setDraft({ ...draft, base_model: e.target.value })}
          onKeyDown={addOnEnter}
          placeholder={BASE_EXAMPLE}
        />
      )}
      <Button size="sm" variant="accent" onClick={add}>
        Add model
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setProblem(null);
          setDraft(EMPTY_DRAFT);
          setAdding(false);
        }}
      >
        Cancel
      </Button>
      {provider === "bedrock" && hidesItsModel(draft.id.trim()) && (
        <span className="lbl basis-full">
          This ARN doesn't say which model it runs. Enter the base model, so Conclave knows its limits and its
          cost.
        </span>
      )}
    </div>
  );
}
