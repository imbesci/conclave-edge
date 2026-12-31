import { type ModelPoolProvider, type PlatformConfig, type PooledModel, api } from "@/lib/api";
import { baseModelProblem } from "@/lib/agents/bedrock";
import { rebaseForm } from "@/lib/interface/form-merge";
import { ApiError } from "@/lib/http/request";
import { type Dispatch, type SetStateAction, type RefObject, useState } from "react";
import { toast } from "sonner";
import { usePlatformForm } from "./usePlatformForm";
import { POOL_PROVIDERS } from "../model-pool/ModelPoolEditor";
import { MAX_SYSTEM_PROMPT_CHARS, FIELD_NAMES } from "../platform-constants";
import { poolKey, readPool, platformForm } from "../platform-helpers";
import type { PlatformForm } from "../platform-types";

export const NUMBER_FIELDS = [
  "max_task_runtime_seconds",
  "max_concurrent_tasks_per_room",
  "max_subagent_turns",
  "max_concurrent_subagents",
];
type UsePlatformActionsOptions = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
  form: PlatformForm;
  setForm: Dispatch<SetStateAction<PlatformForm>>;
  formRef: RefObject<PlatformForm>;
  platformFormState: ReturnType<typeof usePlatformForm>;
  changedNames: string[];
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  savingConfig: boolean;
  setSavingConfig: Dispatch<SetStateAction<boolean>>;
};
type UsePlatformSavingOptions = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
  form: PlatformForm;
  setForm: Dispatch<SetStateAction<PlatformForm>>;
  formRef: RefObject<PlatformForm>;
  changedNames: string[];
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  savingConfig: boolean;
  setSavingConfig: Dispatch<SetStateAction<boolean>>;
  baseRef: RefObject<{ version: number; form: PlatformForm } | null>;
  takeOver: (latest: PlatformConfig) => boolean;
  setOthersChanged: Dispatch<SetStateAction<boolean>>;
  changed: (keyof PlatformForm)[];
};

function usePlatformSaving({
  may,
  onChanged,
  form,
  setForm,
  formRef,
  changedNames,
  reason,
  setReason,
  savingConfig,
  setSavingConfig,
  baseRef,
  takeOver,
  setOthersChanged,
  changed,
}: UsePlatformSavingOptions) {
  const savePlatformConfig = async () => {
    const base = baseRef.current;
    if (!(may.models || may.safety) || savingConfig || !base) return;
    if (changed.length === 0) return;

    const body: Record<string, unknown> = {};
    const promptPatch: Record<string, string> = {};
    const poolPatch: Partial<Record<ModelPoolProvider, PooledModel[]>> = {};
    for (const field of changed) {
      const value = form[field];
      if (field.startsWith("prompt_")) {
        const roleId = field.slice("prompt_".length);
        const textVal = String(value);
        if (textVal.length > MAX_SYSTEM_PROMPT_CHARS)
          return void toast.error(
            `The ${FIELD_NAMES[field]} can be ${MAX_SYSTEM_PROMPT_CHARS.toLocaleString()} characters at most.`,
          );
        promptPatch[roleId] = textVal.trim() ? textVal : "";
        continue;
      }
      const poolOf = POOL_PROVIDERS.find((p) => poolKey(p.id) === field);
      if (poolOf) {
        const pool = readPool(form, poolOf.id).map((m) => {
          const base = m.base_model?.trim();
          return {
            id: m.id,
            name: m.name.trim(),
            note: m.note.trim(),
            ...(base ? { base_model: base } : {}),
          };
        });
        const unnamed = pool.find((m) => !m.name);
        if (unnamed) return void toast.error(`Give ${unnamed.id} a friendly name.`);
        const wrongBase = pool.map((m) => baseModelProblem(m.id, m.base_model?.trim() ?? "")).find(Boolean);
        if (wrongBase) return void toast.error(wrongBase);
        poolPatch[poolOf.id] = pool;
        continue;
      }
      body[field] = NUMBER_FIELDS.includes(field)
        ? Number(value)
        : typeof value === "string"
          ? value.trim()
          : value;
    }
    if (Object.keys(promptPatch).length > 0) body.system_prompts = promptPatch;
    if (Object.keys(poolPatch).length > 0) body.model_pools = poolPatch;

    setSavingConfig(true);
    try {
      const latest = await api.platformConfig();
      if (takeOver(latest)) {
        setOthersChanged(true);
        toast.error("Someone else changed these settings. Check them, then save again.");
        return;
      }
      const saved = await api.updatePlatformConfig({
        ...body,
        base_version: base.version,
        reason: reason.trim() || `Changed ${changedNames.join(", ")}`.slice(0, 500),
      });
      const fresh = platformForm(saved);
      setForm(rebaseForm(form, formRef.current, fresh));
      baseRef.current = { version: saved.version, form: fresh };
      setOthersChanged(false);
      setReason("");
      toast.success("Saved");
      onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const latest = await api.platformConfig().catch(() => null);
        if (latest && takeOver(latest)) setOthersChanged(true);
      }
      toast.error((err as Error).message || "Could not save the settings");
    } finally {
      setSavingConfig(false);
    }
  };
  return savePlatformConfig;
}

export function usePlatformActions({
  may,
  onChanged,
  form,
  setForm,
  formRef,
  platformFormState,
  changedNames,
  reason,
  setReason,
  savingConfig,
  setSavingConfig,
}: UsePlatformActionsOptions) {
  const { baseRef, takeOver, setOthersChanged, changed } = platformFormState;

  const savePlatformConfig = usePlatformSaving({
    may,
    onChanged,
    form,
    setForm,
    formRef,
    changedNames,
    reason,
    setReason,
    savingConfig,
    setSavingConfig,
    baseRef,
    takeOver,
    setOthersChanged,
    changed,
  });
  const [savingKey, setSavingKey] = useState(false);
  const runKeyOp = async (op: () => Promise<unknown>, okMsg: string, errMsg: string) => {
    setSavingKey(true);
    try {
      await op();
      toast.success(okMsg);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || errMsg);
    } finally {
      setSavingKey(false);
    }
  };
  return { savePlatformConfig, savingKey, runKeyOp };
}
