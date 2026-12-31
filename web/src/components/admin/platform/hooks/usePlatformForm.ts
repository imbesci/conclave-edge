import { type PlatformConfig, type ModelPoolProvider, api } from "@/lib/api";
import { changedFields, rebaseForm } from "@/lib/interface/form-merge";
import { registerUnsavedSource } from "@/lib/interface/unsaved-guard";
import {
  type Dispatch,
  type SetStateAction,
  type RefObject,
  useEffect,
  useState,
  useRef,
  useCallback,
} from "react";
import { platformForm, isPoolProvider, readPool } from "../platform-helpers";
import type { PlatformForm } from "../platform-types";

type UsePlatformFormOptions = {
  platform: PlatformConfig | undefined;
  form: PlatformForm;
  setForm: Dispatch<SetStateAction<PlatformForm>>;
  formRef: RefObject<PlatformForm>;
  setBuiltInModes: Dispatch<SetStateAction<Record<string, string>>>;
};

type UsePlatformFormChangesOptions = {
  platform: PlatformConfig | undefined;
  form: PlatformForm;
  setForm: Dispatch<SetStateAction<PlatformForm>>;
  formRef: RefObject<PlatformForm>;
  setBuiltInModes: Dispatch<SetStateAction<Record<string, string>>>;
};

type UseProviderChangesOptions = {
  platform: PlatformConfig | undefined;
  form: PlatformForm;
  setForm: Dispatch<SetStateAction<PlatformForm>>;
  formRef: RefObject<PlatformForm>;
  setBuiltInModes: Dispatch<SetStateAction<Record<string, string>>>;
};

function useProviderChanges({
  platform,
  form,
  setForm,
  formRef,
  setBuiltInModes,
}: UseProviderChangesOptions) {
  useEffect(() => {
    api
      .agentModes()
      .then((modes) =>
        setBuiltInModes(Object.fromEntries(modes.map((m) => [`mode_${m.id}`, m.instructions]))),
      )
      .catch(() => undefined);
  }, []);
  const version = platform?.version;
  const [flagged, setFlagged] = useState<{ unavailable: string[]; unpriced: string[] }>({
    unavailable: [],
    unpriced: [],
  });
  useEffect(() => {
    let current = true;
    api
      .models(true)
      .then((m) => {
        if (current) setFlagged({ unavailable: m.unavailable ?? [], unpriced: m.unpriced ?? [] });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [version]);
  const baseRef = useRef<{ version: number; form: PlatformForm } | null>(null);
  const takeOver = useCallback((latest: PlatformConfig): boolean => {
    const base = baseRef.current;
    const fresh = platformForm(latest);
    if (!base) {
      baseRef.current = { version: latest.version, form: fresh };
      setForm(fresh);
      return false;
    }
    if (latest.version <= base.version) return false;
    const mine = changedFields(base.form, formRef.current).length > 0;
    setForm(rebaseForm(base.form, formRef.current, fresh));
    baseRef.current = { version: latest.version, form: fresh };
    return mine;
  }, []);
  const [othersChanged, setOthersChanged] = useState(false);
  useEffect(() => {
    if (platform && takeOver(platform)) setOthersChanged(true);
  }, [platform, takeOver]);
  const [poolTab, setPoolTab] = useState<ModelPoolProvider | null>(null);
  const chooseProvider = (next: string) => {
    setPoolTab(null);
    setForm((f) => {
      const form = { ...f, model_provider: next };
      if (!isPoolProvider(next)) return form;
      const ids = readPool(f, next).map((m) => m.id);
      const saved = baseRef.current?.form;
      const back = saved?.model_provider === next ? saved : f;
      const lead = [f.lead_model, back.lead_model].find((id) => ids.includes(id)) ?? ids[0] ?? "";
      const specialist = [f.specialist_model, back.specialist_model].find((id) => ids.includes(id)) ?? "";
      return { ...form, lead_model: lead, specialist_model: specialist };
    });
  };
  const changed = baseRef.current ? changedFields(baseRef.current.form, form) : [];
  const unsaved = changed.length > 0;
  useEffect(
    () =>
      unsaved
        ? registerUnsavedSource(() => "Your changes to the platform settings aren’t saved.")
        : undefined,
    [unsaved],
  );
  return {
    flagged,
    baseRef,
    takeOver,
    othersChanged,
    setOthersChanged,
    poolTab,
    setPoolTab,
    chooseProvider,
    changed,
    unsaved,
  };
}

function usePlatformFormChanges({
  platform,
  form,
  setForm,
  formRef,
  setBuiltInModes,
}: UsePlatformFormChangesOptions): {
  flagged: { unavailable: string[]; unpriced: string[] };
  baseRef: RefObject<{ version: number; form: PlatformForm } | null>;
  takeOver: (latest: PlatformConfig) => boolean;
  othersChanged: boolean;
  setOthersChanged: Dispatch<SetStateAction<boolean>>;
  poolTab: ModelPoolProvider | null;
  setPoolTab: Dispatch<SetStateAction<ModelPoolProvider | null>>;
  chooseProvider: (next: string) => void;
  changed: (
    | "actions_frozen"
    | "prompt_lead"
    | "prompt_researcher"
    | "prompt_reviewer"
    | "prompt_mode_sandbox"
    | "prompt_mode_research"
    | "prompt_mode_audit"
    | "prompt_extractor"
    | "prompt_checker"
    | "prompt_watcher"
    | "pool_openrouter"
    | "pool_bedrock"
    | "disabled_servers"
    | "disabled_tools"
    | "export_deny_regex"
    | "default_label_mode"
    | "verification_floor"
    | "model_provider"
    | "lead_model"
    | "specialist_model"
    | "max_task_runtime_seconds"
    | "max_concurrent_tasks_per_room"
    | "max_subagent_turns"
    | "max_concurrent_subagents"
    | "lead_thinking_level"
    | "subagent_thinking_level"
  )[];
  unsaved: boolean;
} {
  const {
    flagged,
    baseRef,
    takeOver,
    othersChanged,
    setOthersChanged,
    poolTab,
    setPoolTab,
    chooseProvider,
    changed,
    unsaved,
  } = useProviderChanges({ platform, form, setForm, formRef, setBuiltInModes });

  return {
    flagged,
    baseRef,
    takeOver,
    othersChanged,
    setOthersChanged,
    poolTab,
    setPoolTab,
    chooseProvider,
    changed,
    unsaved,
  };
}

export function usePlatformForm({
  platform,
  form,
  setForm,
  formRef,
  setBuiltInModes,
}: UsePlatformFormOptions): {
  flagged: { unavailable: string[]; unpriced: string[] };
  baseRef: RefObject<{ version: number; form: PlatformForm } | null>;
  takeOver: (latest: PlatformConfig) => boolean;
  othersChanged: boolean;
  setOthersChanged: Dispatch<SetStateAction<boolean>>;
  poolTab: ModelPoolProvider | null;
  setPoolTab: Dispatch<SetStateAction<ModelPoolProvider | null>>;
  chooseProvider: (next: string) => void;
  changed: (
    | "actions_frozen"
    | "prompt_lead"
    | "prompt_researcher"
    | "prompt_reviewer"
    | "prompt_mode_sandbox"
    | "prompt_mode_research"
    | "prompt_mode_audit"
    | "prompt_extractor"
    | "prompt_checker"
    | "prompt_watcher"
    | "pool_openrouter"
    | "pool_bedrock"
    | "disabled_servers"
    | "disabled_tools"
    | "export_deny_regex"
    | "default_label_mode"
    | "verification_floor"
    | "model_provider"
    | "lead_model"
    | "specialist_model"
    | "max_task_runtime_seconds"
    | "max_concurrent_tasks_per_room"
    | "max_subagent_turns"
    | "max_concurrent_subagents"
    | "lead_thinking_level"
    | "subagent_thinking_level"
  )[];
  unsaved: boolean;
} {
  const {
    flagged,
    baseRef,
    takeOver,
    othersChanged,
    setOthersChanged,
    poolTab,
    setPoolTab,
    chooseProvider,
    changed,
    unsaved,
  } = usePlatformFormChanges({ platform, form, setForm, formRef, setBuiltInModes });
  return {
    flagged,
    baseRef,
    takeOver,
    othersChanged,
    setOthersChanged,
    poolTab,
    setPoolTab,
    chooseProvider,
    changed,
    unsaved,
  };
}
