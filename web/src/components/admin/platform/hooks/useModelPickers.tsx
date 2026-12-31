import { Button } from "@/components/ui/Button";
import { type ModelPoolProvider, type PooledModel, THINKING_LABELS } from "@/lib/api";
import { type Dispatch, type SetStateAction, type JSX, useState } from "react";
import { NumberSelect } from "../../pickers/NumberSelect";
import { POOL_PROVIDERS } from "../model-pool/ModelPoolEditor";
import { readPool, isPoolProvider } from "../platform-helpers";
import type { PlatformForm, Open } from "../platform-types";

type UseModelPickersOptions = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  poolTab: ModelPoolProvider | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
};
type UsePlatformFieldPickersOptions = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  pools: { models: PooledModel[]; id: ModelPoolProvider; label: string; example: string }[];
};

function usePlatformFieldPickers({ may, form, set, setOpen, pools }: UsePlatformFieldPickersOptions) {
  const defaultPicker = (field: "lead_model" | "specialist_model", label: string, blank: string | null) => {
    const value = form[field];
    const listed = pools.some((p) => p.models.some((m) => m.id === value));
    return (
      <select
        aria-label={label}
        disabled={!may.models || form.model_provider === "scripted"}
        value={value}
        onChange={(e) => set(field, e.target.value)}
      >
        {blank !== null ? (
          <option value="">{blank}</option>
        ) : (
          !value && (
            <option value="" disabled>
              Choose a model
            </option>
          )
        )}
        {value && !listed && (
          <option value={value}>
            {form.model_provider === "scripted" ? value : `${value} (not one of your models)`}
          </option>
        )}
        {pools.map((p) => (
          <optgroup key={p.id} label={p.label}>
            {p.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name || m.id}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    );
  };
  const thinkingPicker = (field: "lead_thinking_level" | "subagent_thinking_level", label: string) => (
    <select
      aria-label={label}
      disabled={!may.models}
      value={form[field]}
      onChange={(e) => set(field, e.target.value)}
    >
      {Object.entries(THINKING_LABELS).map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  );
  const number = (
    field: keyof PlatformForm,
    label: string,
    presets: number[],
    words: (n: number) => string,
  ) => (
    <NumberSelect
      aria-label={label}
      disabled={!may.models}
      presets={presets}
      words={words}
      value={form[field] as string}
      onChange={(v) => set(field, v)}
    />
  );
  const change = (what: Open, of: string, editable: boolean) => (
    <Button
      size="sm"
      variant="outline"
      aria-label={`${editable ? "Change" : "See"} ${of}`}
      onClick={() => setOpen(what)}
    >
      {editable ? "Change" : "See"}
    </Button>
  );
  return { defaultPicker, thinkingPicker, number, change };
}

export function useModelPickers({ may, form, set, poolTab, setOpen }: UseModelPickersOptions): {
  shownPool: ModelPoolProvider;
  inUse: ModelPoolProvider | null;
  enabledWords: string;
  defaultPicker: (
    field: "lead_model" | "specialist_model",
    label: string,
    blank: string | null,
  ) => JSX.Element;
  thinkingPicker: (field: "lead_thinking_level" | "subagent_thinking_level", label: string) => JSX.Element;
  number: (
    field: keyof PlatformForm,
    label: string,
    presets: number[],
    words: (n: number) => string,
  ) => JSX.Element;
  change: (what: Open, of: string, editable: boolean) => JSX.Element;
  done: JSX.Element;
  openrouterKey: string;
  setOpenrouterKey: Dispatch<SetStateAction<string>>;
} {
  const choosing = POOL_PROVIDERS.filter((p) => !form.model_provider || p.id === form.model_provider);
  const pools = choosing.map((p) => ({ ...p, models: readPool(form, p.id) }));
  const shownPool = poolTab ?? (isPoolProvider(form.model_provider) ? form.model_provider : "openrouter");
  const inUse = isPoolProvider(form.model_provider) ? form.model_provider : null;
  const enabledWords = [
    ...new Set(choosing.flatMap((p) => readPool(form, p.id).map((m) => m.name || m.id))),
  ].join(", ");
  const { defaultPicker, thinkingPicker, number, change } = usePlatformFieldPickers({
    may,
    form,
    set,
    setOpen,
    pools,
  });
  const done = (
    <Button variant="accent" onClick={() => setOpen(null)}>
      Done
    </Button>
  );
  const [openrouterKey, setOpenrouterKey] = useState("");
  return {
    shownPool,
    inUse,
    enabledWords,
    defaultPicker,
    thinkingPicker,
    number,
    change,
    done,
    openrouterKey,
    setOpenrouterKey,
  };
}
