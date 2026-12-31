import { History } from "lucide-react";
import {
  type JSX,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import {
  api,
  ApiError,
  THINKING_LABELS,
  type ConnectorConfig,
  type ModelPoolProvider,
  type PlatformConfig,
  type PooledModel,
  type ProviderSecretStatus,
} from "@/lib/api";
import { baseModelProblem } from "@/lib/bedrock";
import { EXPORT_CHECKS, readExportPattern, tryExportPattern, writeExportPattern } from "@/lib/export-check";
import { changedFields, rebaseForm } from "@/lib/form-merge";
import { blockedLists, type CatalogServer, choiceInWords, type ToolChoices } from "@/lib/tool-choice";
import { registerUnsavedSource } from "@/lib/unsaved-guard";
import { cn, dateTime } from "@/lib/utils";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import { KNOWN_SERVERS } from "./AdminConnectorsTab";
import { READING_RULES, runsInWords } from "./AdminDivisionsTab";
import { NumberSelect, PickField, PickList, ToolPicker, useToolCatalog } from "./AdminPickers";
import { AdminDetailsBox, AdminField } from "./AdminPrimitives";
import { ModelPoolEditor, POOL_PROVIDERS } from "./ModelPoolEditor";

const MAX_SYSTEM_PROMPT_CHARS = 32_000;

const PROMPT_ROLES = [
  {
    id: "lead",
    label: "Every chat",
    group: "chat",
    hint: "Goes with every answer in a chat, whatever the mode.",
  },
  {
    id: "mode_sandbox",
    label: "Sandbox mode",
    group: "mode",
    hint: "Added when somebody picks Sandbox in the chat box.",
  },
  {
    id: "mode_research",
    label: "Research mode",
    group: "mode",
    hint: "Added when somebody picks Research in the chat box.",
  },
  {
    id: "mode_audit",
    label: "Audit mode",
    group: "mode",
    hint: "Added when somebody picks Audit in the chat box.",
  },
  { id: "researcher", label: "Search helpers", group: "chat", hint: "Helpers the agent hands searches to." },
  {
    id: "reviewer",
    label: "Checking helpers",
    group: "chat",
    hint: "Helpers the agent asks to check its work.",
  },
  { id: "extractor", label: "Review grids", group: "background", hint: "Fills the cells of a review grid." },
  { id: "checker", label: "Answer checks", group: "background", hint: "Checks the claims in an answer." },
  { id: "watcher", label: "Monitors", group: "background", hint: "Reads what a monitor found." },
] as const;

type PromptRoleId = (typeof PROMPT_ROLES)[number]["id"];
type PromptFieldKey = `prompt_${PromptRoleId}`;
const promptKey = (role: PromptRoleId): PromptFieldKey => `prompt_${role}`;

type PoolFieldKey = `pool_${ModelPoolProvider}`;
const poolKey = (provider: ModelPoolProvider): PoolFieldKey => `pool_${provider}`;
const readPool = (form: PlatformForm, provider: ModelPoolProvider) =>
  JSON.parse(form[poolKey(provider)]) as PooledModel[];
const isPoolProvider = (p: string): p is ModelPoolProvider => POOL_PROVIDERS.some((x) => x.id === p);

type PlatformForm = {
  actions_frozen: boolean;
  disabled_servers: string[];
  disabled_tools: string[];
  export_deny_regex: string;
  default_label_mode: string;
  verification_floor: string;
  model_provider: string;
  lead_model: string;
  specialist_model: string;
  max_task_runtime_seconds: string;
  max_concurrent_tasks_per_room: string;
  max_subagent_turns: string;
  max_concurrent_subagents: string;
  lead_thinking_level: string;
  subagent_thinking_level: string;
} & Record<PromptFieldKey | PoolFieldKey, string>;

const platformForm = (p: Partial<PlatformConfig>): PlatformForm => ({
  actions_frozen: Boolean(p.actions_frozen),
  disabled_servers: p.disabled_servers ?? [],
  disabled_tools: p.disabled_tools ?? [],
  export_deny_regex: p.export_deny_regex ?? "",
  default_label_mode: p.default_label_mode ?? "per_person",
  verification_floor: p.verification_floor ?? "off",
  model_provider: p.model_provider ?? "",
  lead_model: p.lead_model ?? "",
  specialist_model: p.specialist_model ?? "",
  max_task_runtime_seconds: String(p.max_task_runtime_seconds ?? 300),
  max_concurrent_tasks_per_room: String(p.max_concurrent_tasks_per_room ?? 3),
  max_subagent_turns: String(p.max_subagent_turns ?? 40),
  max_concurrent_subagents: String(p.max_concurrent_subagents ?? 3),
  lead_thinking_level: p.lead_thinking_level ?? "medium",
  subagent_thinking_level: p.subagent_thinking_level ?? "medium",
  pool_openrouter: JSON.stringify(p.model_pools?.openrouter ?? []),
  pool_bedrock: JSON.stringify(p.model_pools?.bedrock ?? []),
  ...(Object.fromEntries(
    PROMPT_ROLES.map((r) => [promptKey(r.id), p.system_prompts?.[r.id] ?? ""]),
  ) as Record<PromptFieldKey, string>),
});
const EMPTY_PLATFORM = platformForm({});

const FIELD_NAMES: Record<string, string> = {
  actions_frozen: "outgoing actions",
  disabled_servers: "tools",
  disabled_tools: "tools",
  export_deny_regex: "export check",
  default_label_mode: "what agents may read",
  verification_floor: "answer checking",
  model_provider: "provider",
  lead_model: "main model",
  specialist_model: "helper model",
  max_task_runtime_seconds: "longest run",
  max_concurrent_tasks_per_room: "runs at once",
  max_subagent_turns: "steps per helper",
  max_concurrent_subagents: "helpers at once",
  lead_thinking_level: "main thinking",
  subagent_thinking_level: "helper thinking",
  ...Object.fromEntries(POOL_PROVIDERS.map((p) => [`pool_${p.id}`, `${p.label} models`])),
  ...Object.fromEntries(
    PROMPT_ROLES.map((r) => [`prompt_${r.id}`, `instructions for ${r.label.toLowerCase()}`]),
  ),
};
const NUMBER_FIELDS = [
  "max_task_runtime_seconds",
  "max_concurrent_tasks_per_room",
  "max_subagent_turns",
  "max_concurrent_subagents",
];
const ANSWER_CHECKS = {
  off: "Each room decides",
  on: "Check every answer",
  required: "Check before anything goes out",
} as const;

const timeInWords = (s: number) => {
  if (s < 60 || s % 60) return `${s} seconds`;
  const [n, unit] = s % 3600 ? [s / 60, "minute"] : [s / 3600, "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <h2 className="page-sec-title">{title}</h2>
      </div>
      <div className="set-list">{children}</div>
    </section>
  );
}

function Row({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <strong>{title}</strong>
        {about && <span>{about}</span>}
      </div>
      {children}
    </div>
  );
}

type Open = "tools" | "export" | "models" | "key" | PromptRoleId;

type AdminPlatformTabProps = {
  platform?: PlatformConfig;
  platformHistory: PlatformConfig[];
  connectors: ConnectorConfig[];
  secrets?: Record<string, ProviderSecretStatus>;
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
};

type UsePlatformFormOptions = {
  platform: PlatformConfig | undefined;
  form: PlatformForm;
  setForm: Dispatch<SetStateAction<PlatformForm>>;
  formRef: RefObject<PlatformForm>;
  setBuiltInModes: Dispatch<SetStateAction<Record<string, string>>>;
};

function usePlatformForm({ platform, form, setForm, formRef, setBuiltInModes }: UsePlatformFormOptions): {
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

type UsePlatformActionsOptions = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
  form: PlatformForm;
  setForm: Dispatch<SetStateAction<PlatformForm>>;
  formRef: RefObject<PlatformForm>;
  baseRef: RefObject<{ version: number; form: PlatformForm } | null>;
  takeOver: (latest: PlatformConfig) => boolean;
  setOthersChanged: Dispatch<SetStateAction<boolean>>;
  changed: (keyof PlatformForm)[];
  changedNames: string[];
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  savingConfig: boolean;
  setSavingConfig: Dispatch<SetStateAction<boolean>>;
};

function usePlatformActions({
  may,
  onChanged,
  form,
  setForm,
  formRef,
  baseRef,
  takeOver,
  setOthersChanged,
  changed,
  changedNames,
  reason,
  setReason,
  savingConfig,
  setSavingConfig,
}: UsePlatformActionsOptions) {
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

type UseModelPickersOptions = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  poolTab: ModelPoolProvider | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
};

function useModelPickers({ may, form, set, poolTab, setOpen }: UseModelPickersOptions): {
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

type SafetySectionProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  toolsOff: string;
  exportWords: string;
  change: (what: Open, of: string, editable: boolean) => JSX.Element;
};

function SafetySection({ may, form, set, toolsOff, exportWords, change }: SafetySectionProps) {
  return (
    <Section title="Safety">
      <div className={cn("set-row", form.actions_frozen && "is-alert")}>
        <div className="set-text">
          <strong>Stop everything agents send out</strong>
          <span>
            For an emergency. Blocks emails and other outgoing actions in every room, whatever the approval
            rules say.
          </span>
        </div>
        <input
          type="checkbox"
          className="switch"
          aria-label="Stop everything agents send out"
          disabled={!may.safety}
          checked={form.actions_frozen}
          onChange={(e) => set("actions_frozen", e.target.checked)}
        />
      </div>
      <Row
        title="Tools agents can use"
        about={toolsOff ? `Everything except ${toolsOff}` : "Everything is on"}
      >
        {change("tools", "tools agents can use", may.safety)}
      </Row>
      <Row
        title="Text that stops an export"
        about={exportWords || "Nothing. Passwords and keys are always stopped."}
      >
        {change("export", "text that stops an export", may.safety)}
      </Row>
      <Row title="What agents may read in a room" about="A division or a room can be stricter, never looser.">
        <select
          aria-label="What agents may read in a room"
          disabled={!(may.safety || (may.models && may.relax))}
          value={form.default_label_mode}
          onChange={(e) => set("default_label_mode", e.target.value)}
        >
          {Object.entries(READING_RULES).map(([id, words]) => (
            <option key={id} value={id}>
              {words}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Answer checking" about="The least that happens in every room. A room can ask for more.">
        <select
          aria-label="Answer checking"
          disabled={!may.models}
          value={form.verification_floor}
          onChange={(e) => set("verification_floor", e.target.value)}
        >
          {Object.entries(ANSWER_CHECKS).map(([id, words]) => (
            <option key={id} value={id}>
              {words}
            </option>
          ))}
        </select>
      </Row>
    </Section>
  );
}

type ModelsSectionProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  chooseProvider: (next: string) => void;
  orSecret: ProviderSecretStatus | undefined;
  enabledWords: string;
  defaultPicker: (
    field: "lead_model" | "specialist_model",
    label: string,
    blank: string | null,
  ) => JSX.Element;
  thinkingPicker: (field: "lead_thinking_level" | "subagent_thinking_level", label: string) => JSX.Element;
  change: (what: Open, of: string, editable: boolean) => JSX.Element;
};

function ModelsSection({
  may,
  form,
  chooseProvider,
  orSecret,
  enabledWords,
  defaultPicker,
  thinkingPicker,
  change,
}: ModelsSectionProps) {
  return (
    <Section title="Models">
      <Row title="Provider" about="Where the models run.">
        <select
          aria-label="Provider"
          disabled={!may.models}
          value={form.model_provider}
          onChange={(e) => chooseProvider(e.target.value)}
        >
          <option value="">Set on the server</option>
          <option value="openrouter">OpenRouter</option>
          <option value="bedrock">AWS Bedrock</option>
          <option value="scripted">Scripted (for tests)</option>
        </select>
      </Row>
      {may.keys && (
        <Row
          title="OpenRouter key"
          about={
            !orSecret?.configured
              ? "None yet"
              : orSecret.source === "stored"
                ? `Saved, encrypted${orSecret.hint ? ` · ${orSecret.hint}` : ""}`
                : `Set on the server${orSecret.hint ? ` · ${orSecret.hint}` : ""}`
          }
        >
          {change("key", "the OpenRouter key", true)}
        </Row>
      )}
      <Row title="Models people can pick" about={enabledWords || "None yet"}>
        {change("models", "models people can pick", may.models)}
      </Row>
      <Row title="Main model" about="Answers when nobody picks another in the chat.">
        {defaultPicker("lead_model", "Main model", form.model_provider ? null : "Set on the server")}
      </Row>
      <Row
        title="Main model’s thinking"
        about="More thinking is slower and costs more. People can change it in a chat."
      >
        {thinkingPicker("lead_thinking_level", "Main model’s thinking")}
      </Row>
      <Row title="Helper model" about="For the helpers an agent hands work to.">
        {defaultPicker("specialist_model", "Helper model", "Same as the main model")}
      </Row>
      <Row title="Helper model’s thinking">
        {thinkingPicker("subagent_thinking_level", "Helper model’s thinking")}
      </Row>
    </Section>
  );
}

type LimitsSectionProps = {
  number: (
    field: keyof PlatformForm,
    label: string,
    presets: number[],
    words: (n: number) => string,
  ) => JSX.Element;
};

function LimitsSection({ number }: LimitsSectionProps) {
  return (
    <Section title="Limits">
      <Row title="Longest run" about="An agent is stopped after this.">
        {number(
          "max_task_runtime_seconds",
          "Longest run",
          [60, 120, 300, 600, 900, 1800, 3600, 7200, 14400],
          timeInWords,
        )}
      </Row>
      <Row title="Runs at once in a room" about="A division can set less, not more.">
        {number(
          "max_concurrent_tasks_per_room",
          "Runs at once in a room",
          [1, 2, 3, 5, 10, 20, 50],
          runsInWords,
        )}
      </Row>
      <Row title="Helpers at once in a run">
        {number("max_concurrent_subagents", "Helpers at once in a run", [1, 2, 3, 4, 5, 6, 8, 10], (n) =>
          n === 1 ? "1 helper" : `${n} helpers`,
        )}
      </Row>
      <Row title="Steps a helper may take" about="It has to finish within this many.">
        {number(
          "max_subagent_turns",
          "Steps a helper may take",
          [5, 10, 20, 30, 40, 60, 80],
          (n) => `${n} steps`,
        )}
      </Row>
    </Section>
  );
}

type PlatformHistoryProps = { platformHistory: PlatformConfig[] };

function PlatformHistory({ platformHistory }: PlatformHistoryProps) {
  return (
    <div className="mt-5">
      <AdminDetailsBox
        summary={
          <>
            <History size={14} />
            <span>Earlier changes ({platformHistory.length})</span>
          </>
        }
      >
        <div className="mt-2.5 flex flex-col gap-1.5">
          {platformHistory.slice(0, 15).map((h) => (
            <div
              key={h.version}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-[9px] text-[12.5px]"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="lbl">{h.version}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{h.reason || "No reason given"}</span>
                {h.actions_frozen && <Badge variant="destructive">Outgoing actions stopped</Badge>}
              </div>
              <span className="lbl">
                {h.changed_by || "system"}
                {h.created_at ? ` · ${dateTime(h.created_at)}` : ""}
              </span>
            </div>
          ))}
        </div>
      </AdminDetailsBox>
    </div>
  );
}

type SaveBarProps = {
  changedNames: string[];
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  discard: () => void;
  savingConfig: boolean;
  savePlatformConfig: () => Promise<undefined>;
};

function SaveBar({
  changedNames,
  reason,
  setReason,
  discard,
  savingConfig,
  savePlatformConfig,
}: SaveBarProps) {
  return (
    <div className="save-bar" role="region" aria-label="Unsaved changes">
      <span className="save-bar-text" title={changedNames.join(", ")}>
        <strong>Not saved yet:</strong> {changedNames.join(", ")}
      </span>
      <input
        aria-label="Why (optional)"
        value={reason}
        maxLength={500}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why? (optional)"
      />
      <span className="flex gap-2">
        <Button variant="outline" disabled={savingConfig} onClick={discard}>
          Discard
        </Button>
        <Button variant="accent" disabled={savingConfig} onClick={() => void savePlatformConfig()}>
          {savingConfig ? "Saving…" : "Save changes"}
        </Button>
      </span>
    </div>
  );
}

type AgentToolsModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  servers: CatalogServer[] | null;
  noCatalog: boolean;
  tools: ToolChoices | null;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  done: JSX.Element;
};

function AgentToolsModal({ may, servers, noCatalog, tools, open, setOpen, done }: AgentToolsModalProps) {
  return (
    <Modal
      open={open === "tools"}
      onOpenChange={(v) => !v && setOpen(null)}
      title="Tools agents can use"
      footer={done}
    >
      <span className="lbl">
        What you turn off here is off in every room, for everybody. A division can turn off more for itself.
      </span>
      {servers && tools ? (
        <ToolPicker servers={servers} choices={tools} disabled={!may.safety} />
      ) : (
        <span className="lbl">
          {noCatalog ? "The list of tools didn’t load. Refresh the page and try again." : "Loading…"}
        </span>
      )}
    </Modal>
  );
}

type ExportStopWordsModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  exportCheck: { ticked: string[]; own: string };
  sample: string;
  setSample: Dispatch<SetStateAction<string>>;
  exportTrial: { problem: string } | { stops: boolean };
  setExport: (ticked: string[], own: string) => void;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  done: JSX.Element;
};

function ExportStopWordsModal({
  may,
  exportCheck,
  sample,
  setSample,
  exportTrial,
  setExport,
  open,
  setOpen,
  done,
}: ExportStopWordsModalProps) {
  return (
    <Modal
      open={open === "export"}
      onOpenChange={(v) => !v && setOpen(null)}
      title="Text that stops an export"
      footer={done}
    >
      <span className="lbl">
        An agent can’t export a file, or save a report, that has any of this in it. Passwords and keys are
        always stopped.
      </span>
      <PickField label="Stop when it has">
        <PickList
          label="Stop when it has"
          disabled={!may.safety}
          options={EXPORT_CHECKS}
          value={exportCheck.ticked}
          onChange={(ticked) => setExport(ticked, exportCheck.own)}
        />
      </PickField>
      <AdminField
        label="Your own pattern (optional)"
        hint="A regular expression, for example a project’s code name: Project (Orion|Vega)"
      >
        <input
          disabled={!may.safety}
          className="font-mono"
          maxLength={Math.max(
            exportCheck.own.length,
            499 - writeExportPattern(exportCheck.ticked, "").length,
          )}
          value={exportCheck.own}
          onChange={(e) => setExport(exportCheck.ticked, e.target.value)}
        />
      </AdminField>
      {"problem" in exportTrial && (
        <span role="alert" className="lbl text-[var(--alert-ink)]">
          This pattern may not work: {exportTrial.problem}. It is checked again when you save.
        </span>
      )}
      <AdminField label="Try it">
        <input
          value={sample}
          onChange={(e) => setSample(e.target.value)}
          placeholder="Type or paste some text"
        />
      </AdminField>
      {sample && "stops" in exportTrial && (
        <span role="status" className={cn("lbl", exportTrial.stops && "text-[var(--alert-ink)]")}>
          {exportTrial.stops ? "This would be stopped." : "This would go through."}
        </span>
      )}
    </Modal>
  );
}

type ModelPoolModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  flagged: { unavailable: string[]; unpriced: string[] };
  setPoolTab: Dispatch<SetStateAction<ModelPoolProvider | null>>;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  shownPool: ModelPoolProvider;
  inUse: ModelPoolProvider | null;
  done: JSX.Element;
};

function ModelPoolModal({
  may,
  form,
  set,
  flagged,
  setPoolTab,
  open,
  setOpen,
  shownPool,
  inUse,
  done,
}: ModelPoolModalProps) {
  return (
    <Modal
      open={open === "models"}
      onOpenChange={(v) => !v && setOpen(null)}
      title="Models people can pick"
      footer={done}
    >
      <ModelPoolEditor
        provider={shownPool}
        onProvider={inUse ? undefined : setPoolTab}
        pool={readPool(form, shownPool)}
        onChange={(pool) => set(poolKey(shownPool), JSON.stringify(pool))}
        lead={form.lead_model}
        specialist={form.specialist_model}
        unavailable={flagged.unavailable}
        unpriced={flagged.unpriced}
        disabled={!may.models}
      />
    </Modal>
  );
}

type ModeInstructionsModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  prompt: (typeof PROMPT_ROLES)[number] | undefined;
  promptText: string;
  builtIn: string | undefined;
  done: JSX.Element;
};

function ModeInstructionsModal({
  may,
  set,
  setOpen,
  prompt,
  promptText,
  builtIn,
  done,
}: ModeInstructionsModalProps) {
  return (
    <Modal
      open={Boolean(prompt)}
      onOpenChange={(v) => !v && setOpen(null)}
      title={`Instructions for ${prompt?.label.toLowerCase() ?? ""}`}
      footer={
        <>
          {may.models && promptText.trim() && (
            <Button variant="outline" onClick={() => prompt && set(promptKey(prompt.id), "")}>
              {prompt?.group === "chat" ? "Clear" : "Use the built-in ones"}
            </Button>
          )}
          {done}
        </>
      }
    >
      {prompt && (
        <>
          <span className="lbl">{prompt.hint} Changes count from the next run.</span>
          {!promptText.trim() && prompt.group !== "chat" && (
            <div className="safe-note !mt-0 whitespace-pre-wrap">
              <strong>In use now: the built-in instructions.</strong>
              {builtIn && (
                <>
                  {"\n"}
                  {builtIn}
                </>
              )}
              {builtIn && may.models && (
                <>
                  {"\n"}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => set(promptKey(prompt.id), builtIn)}
                  >
                    Start from these
                  </button>
                </>
              )}
            </div>
          )}
          <AdminField
            label="Your own instructions"
            hint={`${promptText.length.toLocaleString()} of ${MAX_SYSTEM_PROMPT_CHARS.toLocaleString()} characters`}
          >
            <textarea
              rows={12}
              className="w-full resize-y"
              disabled={!may.models}
              maxLength={MAX_SYSTEM_PROMPT_CHARS}
              value={promptText}
              onChange={(e) => set(promptKey(prompt.id), e.target.value)}
            />
          </AdminField>
        </>
      )}
    </Modal>
  );
}

type OpenrouterKeyModalProps = {
  savingKey: boolean;
  runKeyOp: (op: () => Promise<unknown>, okMsg: string, errMsg: string) => Promise<void>;
  orSecret: ProviderSecretStatus | undefined;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  openrouterKey: string;
  setOpenrouterKey: Dispatch<SetStateAction<string>>;
};

function OpenrouterKeyModal({
  savingKey,
  runKeyOp,
  orSecret,
  open,
  setOpen,
  openrouterKey,
  setOpenrouterKey,
}: OpenrouterKeyModalProps) {
  return (
    <Modal
      open={open === "key"}
      onOpenChange={(v) => {
        if (!v) {
          setOpen(null);
          setOpenrouterKey("");
        }
      }}
      title="OpenRouter key"
      formId="openrouter-key-form"
      onSubmit={(e) => {
        e.preventDefault();
        const key = openrouterKey.trim();
        if (!key || savingKey) return;
        void runKeyOp(
          async () => {
            await api.setProviderSecret("openrouter", key);
            setOpenrouterKey("");
            setOpen(null);
          },
          "Saved the OpenRouter key",
          "Could not save the key",
        );
      }}
      footer={
        <>
          {orSecret?.source === "stored" && (
            <Button
              variant="outline"
              disabled={savingKey}
              onClick={() =>
                void runKeyOp(
                  async () => {
                    await api.deleteProviderSecret("openrouter");
                    setOpen(null);
                  },
                  "Deleted the saved key",
                  "Could not delete the key",
                )
              }
            >
              Delete the saved key
            </Button>
          )}
          <Button type="submit" variant="accent" disabled={!openrouterKey.trim() || savingKey}>
            {savingKey ? "Saving…" : "Save key"}
          </Button>
        </>
      }
    >
      <AdminField
        label={orSecret?.configured ? "New key" : "Key"}
        hint="Kept encrypted, and used from the next run. Nobody can read it back here. This saves right away."
      >
        <input
          type="password"
          autoComplete="new-password"
          value={openrouterKey}
          onChange={(e) => setOpenrouterKey(e.target.value)}
          placeholder="sk-or-v1-…"
        />
      </AdminField>
    </Modal>
  );
}

function useAvailableTools(
  connectors: ConnectorConfig[],
  form: PlatformForm,
  setForm: Dispatch<SetStateAction<PlatformForm>>,
  servers: CatalogServer[] | null,
) {
  const tools = useMemo(
    () =>
      servers &&
      blockedLists(
        servers,
        { servers: form.disabled_servers, tools: form.disabled_tools },
        (id) => KNOWN_SERVERS.includes(id) || connectors.some((c) => c.server_id === id),
        (next) => setForm((f) => ({ ...f, disabled_servers: next.servers, disabled_tools: next.tools })),
      ),
    [servers, connectors, form.disabled_servers, form.disabled_tools],
  );
  const blockedCount = form.disabled_servers.length + form.disabled_tools.length;
  const toolsOff =
    blockedCount === 0
      ? ""
      : servers && tools
        ? choiceInWords(servers, tools, "off")
        : [...form.disabled_servers, ...form.disabled_tools].join(", ");
  return { tools, toolsOff };
}

export function AdminPlatformTab({
  platform,
  platformHistory,
  connectors,
  secrets,
  may,
  onChanged,
}: AdminPlatformTabProps) {
  const [form, setForm] = useState<PlatformForm>(EMPTY_PLATFORM);
  const formRef = useRef(form);
  formRef.current = form;
  const set = <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) =>
    setForm((f) => ({ ...f, [field]: value }));
  const [builtInModes, setBuiltInModes] = useState<Record<string, string>>({});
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
  } = usePlatformForm({ platform, form, setForm, formRef, setBuiltInModes });
  const changedNames = [...new Set(changed.map((f) => FIELD_NAMES[f] ?? f))];
  const { servers, failed: noCatalog } = useToolCatalog(connectors);
  const { tools, toolsOff } = useAvailableTools(connectors, form, setForm, servers);
  const exportCheck = readExportPattern(form.export_deny_regex);
  const [sample, setSample] = useState("");
  const exportTrial = tryExportPattern(form.export_deny_regex, sample);
  const setExport = (ticked: string[], own: string) =>
    set("export_deny_regex", writeExportPattern(ticked, own));
  const exportWords = [
    ...EXPORT_CHECKS.filter((c) => exportCheck.ticked.includes(c.id)).map((c) => c.label),
    ...(exportCheck.own.trim() ? ["your own pattern"] : []),
  ].join(", ");
  const [reason, setReason] = useState("");
  const discard = () => {
    if (baseRef.current) setForm(baseRef.current.form);
    setReason("");
    setOthersChanged(false);
  };
  const [savingConfig, setSavingConfig] = useState(false);
  const { savePlatformConfig, savingKey, runKeyOp } = usePlatformActions({
    may,
    onChanged,
    form,
    setForm,
    formRef,
    baseRef,
    takeOver,
    setOthersChanged,
    changed,
    changedNames,
    reason,
    setReason,
    savingConfig,
    setSavingConfig,
  });
  const orSecret = secrets?.openrouter;
  const [open, setOpen] = useState<Open | null>(null);
  const prompt = PROMPT_ROLES.find((p) => p.id === open);
  const promptText = prompt ? form[promptKey(prompt.id)] : "";
  const builtIn = prompt?.group === "mode" ? builtInModes[prompt.id] : undefined;
  const mayEdit = may.models || may.safety;
  const {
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
  } = useModelPickers({ may, form, set, poolTab, setOpen });
  return (
    <div data-testid="conclave-admin-platform-tab" className="flex flex-col">
      {othersChanged && (
        <div className="safe-note !mt-0 mb-4" role="status">
          Someone else changed these settings while you were editing. The page shows the new settings with
          your changes kept. Check them before you save.
        </div>
      )}

      <SafetySection
        may={may}
        form={form}
        set={set}
        toolsOff={toolsOff}
        exportWords={exportWords}
        change={change}
      />

      <ModelsSection
        may={may}
        form={form}
        chooseProvider={chooseProvider}
        orSecret={orSecret}
        enabledWords={enabledWords}
        defaultPicker={defaultPicker}
        thinkingPicker={thinkingPicker}
        change={change}
      />

      <LimitsSection number={number} />

      <Section title="Instructions">
        {PROMPT_ROLES.map((r) => {
          const own = form[promptKey(r.id)].trim();
          return (
            <Row key={r.id} title={r.label} about={r.hint}>
              <span className="flex items-center gap-3">
                <span className="lbl">{own ? "Your own" : r.group === "chat" ? "None" : "Built in"}</span>
                {change(r.id, `instructions for ${r.label.toLowerCase()}`, may.models)}
              </span>
            </Row>
          );
        })}
      </Section>

      {platformHistory.length > 0 && <PlatformHistory platformHistory={platformHistory} />}

      {unsaved && mayEdit && (
        <SaveBar
          changedNames={changedNames}
          reason={reason}
          setReason={setReason}
          discard={discard}
          savingConfig={savingConfig}
          savePlatformConfig={savePlatformConfig}
        />
      )}

      <AgentToolsModal
        may={may}
        servers={servers}
        noCatalog={noCatalog}
        tools={tools}
        open={open}
        setOpen={setOpen}
        done={done}
      />

      <ExportStopWordsModal
        may={may}
        exportCheck={exportCheck}
        sample={sample}
        setSample={setSample}
        exportTrial={exportTrial}
        setExport={setExport}
        open={open}
        setOpen={setOpen}
        done={done}
      />

      <ModelPoolModal
        may={may}
        form={form}
        set={set}
        flagged={flagged}
        setPoolTab={setPoolTab}
        open={open}
        setOpen={setOpen}
        shownPool={shownPool}
        inUse={inUse}
        done={done}
      />

      <ModeInstructionsModal
        may={may}
        set={set}
        setOpen={setOpen}
        prompt={prompt}
        promptText={promptText}
        builtIn={builtIn}
        done={done}
      />

      <OpenrouterKeyModal
        savingKey={savingKey}
        runKeyOp={runKeyOp}
        orSecret={orSecret}
        open={open}
        setOpen={setOpen}
        openrouterKey={openrouterKey}
        setOpenrouterKey={setOpenrouterKey}
      />
    </div>
  );
}
