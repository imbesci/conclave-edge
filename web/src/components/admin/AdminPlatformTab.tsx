import { AlertTriangle, Cpu, History, KeyRound, MessageSquareText, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  api, ApiError, THINKING_LABELS, type ConnectorConfig, type ModelPoolProvider, type PlatformConfig, type PooledModel,
  type ProviderSecretStatus,
} from "@/lib/api";
import { baseModelProblem } from "@/lib/bedrock";
import { changedFields, rebaseForm, wholeNumberIn } from "@/lib/form-merge";
import { dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { KNOWN_SERVERS } from "./AdminConnectorsTab";
import { AdminCard, AdminDetailsBox, AdminField, AdminSectionHead, AdminToggle, AdminToggleChip } from "./AdminPrimitives";
import { ModelPoolEditor, POOL_PROVIDERS } from "./ModelPoolEditor";

const MAX_SYSTEM_PROMPT_CHARS = 32_000;

const PROMPT_ROLES = [
  { id: "lead", label: "Agent", group: "chat", hint: "Goes with every chat answer, whatever the mode. Leave blank to run with no system prompt." },
  { id: "mode_sandbox", label: "Sandbox mode", group: "mode", hint: "Added when someone picks Sandbox in the chat box." },
  { id: "mode_research", label: "Research mode", group: "mode", hint: "Added when someone picks Research in the chat box." },
  { id: "mode_audit", label: "Audit mode", group: "mode", hint: "Added when someone picks Audit in the chat box." },
  { id: "researcher", label: "Research helper", group: "chat", hint: "A helper the agent can hand searches to. Leave blank to run with no system prompt." },
  { id: "reviewer", label: "Checking helper", group: "chat", hint: "A helper the agent can ask to check its work. Leave blank to run with no system prompt." },
  { id: "extractor", label: "Extractor", group: "background", hint: "Background review-grid worker. Leave blank to use the built-in structured extraction prompt." },
  { id: "checker", label: "Checker", group: "background", hint: "Background answer-checking worker. Leave blank to use the built-in claim-checking prompt." },
  { id: "watcher", label: "Watcher", group: "background", hint: "Background monitor worker. Leave blank to use the built-in monitor prompt." },
] as const;

type PromptRoleId = (typeof PROMPT_ROLES)[number]["id"];
type PromptFieldKey = `prompt_${PromptRoleId}`;
const promptKey = (role: PromptRoleId): PromptFieldKey => `prompt_${role}`;

// A list is kept as text in the form, so its order counts as a change.
type PoolFieldKey = `pool_${ModelPoolProvider}`;
const poolKey = (provider: ModelPoolProvider): PoolFieldKey => `pool_${provider}`;
const readPool = (form: PlatformForm, provider: ModelPoolProvider) => JSON.parse(form[poolKey(provider)]) as PooledModel[];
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
  ...(Object.fromEntries(PROMPT_ROLES.map((r) => [promptKey(r.id), p.system_prompts?.[r.id] ?? ""])) as Record<PromptFieldKey, string>),
});
const EMPTY_PLATFORM = platformForm({});

const NUMBER_LIMITS: Partial<Record<keyof PlatformForm, { label: string; min: number; max: number }>> = {
  max_task_runtime_seconds: { label: "Max task runtime", min: 30, max: 14400 },
  max_concurrent_tasks_per_room: { label: "Max concurrent tasks per room", min: 1, max: 50 },
  max_subagent_turns: { label: "Max turns per helper", min: 5, max: 80 },
  max_concurrent_subagents: { label: "Helpers at once", min: 1, max: 10 },
};

const INLINE_INPUT_CLS =
  "h-[34px] min-w-0 flex-[1_1_180px] rounded-lg border border-[var(--input)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--text)]";

type AdminPlatformTabProps = {
  platform?: PlatformConfig;
  platformHistory: PlatformConfig[];
  connectors: ConnectorConfig[];
  secrets?: Record<string, ProviderSecretStatus>;
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
};

export function AdminPlatformTab({ platform, platformHistory, connectors, secrets, may, onChanged }: AdminPlatformTabProps) {
  const [form, setForm] = useState<PlatformForm>(EMPTY_PLATFORM);
  const baseRef = useRef<{ version: number; form: PlatformForm } | null>(null);
  const formRef = useRef(form);
  formRef.current = form;

  const [othersChanged, setOthersChanged] = useState(false);
  const [newToolPat, setNewToolPat] = useState("");
  const [dlpTestSample, setDlpTestSample] = useState("");
  const [builtInModes, setBuiltInModes] = useState<Record<string, string>>({});
  const [activePromptRole, setActivePromptRole] = useState<PromptRoleId>("lead");
  const [poolTab, setPoolTab] = useState<ModelPoolProvider | null>(null);
  const [reason, setReason] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [openrouterKey, setOpenrouterKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  const [flagged, setFlagged] = useState<{ unavailable: string[]; unpriced: string[] }>({ unavailable: [], unpriced: [] });

  const set = <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => setForm((f) => ({ ...f, [field]: value }));

  useEffect(() => {
    api.agentModes()
      .then((modes) => setBuiltInModes(Object.fromEntries(modes.map((m) => [`mode_${m.id}`, m.instructions]))))
      .catch(() => undefined);
  }, []);

  // Which enabled IDs are malformed depends on what was saved, so ask again after each save.
  const version = platform?.version;
  useEffect(() => {
    let current = true;
    api.models(true).then((m) => { if (current) setFlagged({ unavailable: m.unavailable ?? [], unpriced: m.unpriced ?? [] }); }).catch(() => undefined);
    return () => { current = false; };
  }, [version]);

  const takeOver = useCallback((latest: PlatformConfig): boolean => {
    const base = baseRef.current;
    const fresh = platformForm(latest);
    if (!base) { baseRef.current = { version: latest.version, form: fresh }; setForm(fresh); return false; }
    if (latest.version <= base.version) return false;
    const mine = changedFields(base.form, formRef.current).length > 0;
    setForm(rebaseForm(base.form, formRef.current, fresh));
    baseRef.current = { version: latest.version, form: fresh };
    return mine;
  }, []);

  useEffect(() => { if (platform && takeOver(platform)) setOthersChanged(true); }, [platform, takeOver]);

  /** One provider's models don't exist on another: move both defaults into the new provider's list. */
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

  const allServerChoices = useMemo(
    () => [...new Set([...KNOWN_SERVERS, ...connectors.map((c) => c.server_id), ...form.disabled_servers])],
    [connectors, form.disabled_servers],
  );

  const dlpTestResult = useMemo(() => {
    if (!form.export_deny_regex.trim()) return null;
    try {
      const re = new RegExp(form.export_deny_regex);
      return { valid: true as const, matched: dlpTestSample ? re.test(dlpTestSample) : false };
    } catch (err) {
      return { valid: false as const, error: (err as Error).message };
    }
  }, [form.export_deny_regex, dlpTestSample]);

  const addToolPattern = () => {
    const pat = newToolPat.trim();
    if (!pat) return;
    if (!form.disabled_tools.includes(pat)) set("disabled_tools", [...form.disabled_tools, pat]);
    setNewToolPat("");
  };

  const savePlatformConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const base = baseRef.current;
    if (!(may.models || may.safety) || savingConfig || !base) return;
    const changed = changedFields(base.form, form);
    if (changed.length === 0) return void toast.info("Nothing has changed.");

    const body: Record<string, unknown> = {};
    const promptPatch: Record<string, string> = {};
    const poolPatch: Partial<Record<ModelPoolProvider, PooledModel[]>> = {};
    for (const field of changed) {
      const value = form[field];
      if (field.startsWith("prompt_")) {
        const roleId = field.slice("prompt_".length);
        const textVal = String(value);
        if (textVal.length > MAX_SYSTEM_PROMPT_CHARS) return void toast.error(`${roleId} system prompt cannot exceed ${MAX_SYSTEM_PROMPT_CHARS.toLocaleString()} characters.`);
        promptPatch[roleId] = textVal.trim() ? textVal : "";
        continue;
      }
      const poolOf = POOL_PROVIDERS.find((p) => poolKey(p.id) === field);
      if (poolOf) {
        const pool = readPool(form, poolOf.id).map((m) => {
          const base = m.base_model?.trim();
          return { id: m.id, name: m.name.trim(), note: m.note.trim(), ...(base ? { base_model: base } : {}) };
        });
        const unnamed = pool.find((m) => !m.name);
        if (unnamed) return void toast.error(`Give ${unnamed.id} a friendly name.`);
        const wrongBase = pool.map((m) => baseModelProblem(m.id, m.base_model?.trim() ?? "")).find(Boolean);
        if (wrongBase) return void toast.error(wrongBase);
        poolPatch[poolOf.id] = pool;
        continue;
      }
      const limit = NUMBER_LIMITS[field];
      if (limit) {
        const n = wholeNumberIn(String(value), limit.min, limit.max);
        if (n === null) return void toast.error(`${limit.label} must be a whole number from ${limit.min} to ${limit.max}.`);
        body[field] = n;
      } else {
        body[field] = typeof value === "string" ? value.trim() : value;
      }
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
      const saved = await api.updatePlatformConfig({ ...body, base_version: base.version, reason: reason.trim() || "Updated via Admin & Policy Console" });
      const fresh = platformForm(saved);
      setForm(rebaseForm(form, formRef.current, fresh));
      baseRef.current = { version: saved.version, form: fresh };
      setOthersChanged(false);
      setReason("");
      toast.success("Saved platform configuration");
      onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const latest = await api.platformConfig().catch(() => null);
        if (latest && takeOver(latest)) setOthersChanged(true);
      }
      toast.error((err as Error).message || "Could not save platform config");
    } finally {
      setSavingConfig(false);
    }
  };

  const runKeyOp = async (op: () => Promise<unknown>, okMsg: string, errMsg: string) => {
    setSavingKey(true);
    try { await op(); toast.success(okMsg); onChanged(); }
    catch (err) { toast.error((err as Error).message || errMsg); }
    finally { setSavingKey(false); }
  };

  const activeMeta = PROMPT_ROLES.find((r) => r.id === activePromptRole) ?? PROMPT_ROLES[0];
  const activeField = promptKey(activeMeta.id);
  const activePromptVal = form[activeField];
  const orSecret = secrets?.openrouter;

  // With no provider chosen, the environment decides which one runs, so a default may come from either list.
  const choosing = POOL_PROVIDERS.filter((p) => !form.model_provider || p.id === form.model_provider);
  const pools = choosing.map((p) => ({ ...p, models: readPool(form, p.id) }));
  const shownPool = poolTab ?? (isPoolProvider(form.model_provider) ? form.model_provider : "openrouter");
  const defaultPicker = (field: "lead_model" | "specialist_model", blank: string | null) => {
    const value = form[field];
    const listed = pools.some((p) => p.models.some((m) => m.id === value));
    return (
      <select disabled={!may.models || form.model_provider === "scripted"} value={value} onChange={(e) => set(field, e.target.value)}>
        {blank !== null ? <option value="">{blank}</option> : !value && <option value="" disabled>Choose a model</option>}
        {value && !listed && <option value={value}>{form.model_provider === "scripted" ? value : `${value} (not enabled)`}</option>}
        {pools.map((p) => (
          <optgroup key={p.id} label={p.label}>
            {p.models.map((m) => <option key={m.id} value={m.id}>{m.name || m.id}</option>)}
          </optgroup>
        ))}
      </select>
    );
  };

  const thinkingPicker = (field: "lead_thinking_level" | "subagent_thinking_level") => (
    <select disabled={!may.models} value={form[field]} onChange={(e) => set(field, e.target.value)}>
      {Object.entries(THINKING_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
    </select>
  );

  return (
    <div data-testid="conclave-admin-platform-tab" className="flex flex-col gap-4">
      <form onSubmit={(e) => void savePlatformConfig(e)} className="flex flex-col gap-3.5">
        <AdminCard as="section" danger={form.actions_frozen}>
          <AdminSectionHead icon={<ShieldAlert size={16} />} title="Emergency Kill-Switches & Export Guardrails" right={platform && <Badge variant="outline">Config v{platform.version}</Badge>} />

          <AdminToggle
            boxed
            danger={form.actions_frozen}
            disabled={!may.safety}
            checked={form.actions_frozen}
            onChange={(v) => set("actions_frozen", v)}
            label="Freeze all outbound action tools"
            description={<>Immediately hard-blocks <code>actions.*</code> (such as external email sends) across every space before approval rules run.</>}
          />

          <div className="flex flex-col gap-1.5">
            <span className="lbl font-semibold">Disabled MCP servers (click to toggle block)</span>
            <div className="flex flex-wrap gap-1.5">
              {allServerChoices.map((srv) => {
                const blocked = form.disabled_servers.includes(srv);
                return (
                  <AdminToggleChip key={srv} disabled={!may.safety} blocked={blocked} onClick={() => set("disabled_servers", blocked ? form.disabled_servers.filter((x) => x !== srv) : [...form.disabled_servers, srv])}>
                    {blocked && <AlertTriangle size={11} />}{srv}{blocked ? " (blocked)" : ""}
                  </AdminToggleChip>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="lbl font-semibold">Blocked tool patterns (glob wildcards supported)</span>
            <div className="flex flex-wrap gap-1.5">
              {form.disabled_tools.length === 0 ? <span className="lbl">No specific tool patterns blocked.</span> : form.disabled_tools.map((pat) => (
                <span key={pat} className="inline-flex items-center gap-[5px] rounded-md border border-[var(--alert-line)] bg-[var(--alert-bg)] px-2 py-[3px] font-mono text-[11.5px] text-[var(--alert-ink)]">
                  {pat}
                  {may.safety && (
                    <button type="button" aria-label={`Unblock ${pat}`} className="cursor-pointer border-0 bg-transparent px-0.5 text-[13px] leading-none text-inherit opacity-70 hover:opacity-100" onClick={() => set("disabled_tools", form.disabled_tools.filter((x) => x !== pat))}>×</button>
                  )}
                </span>
              ))}
            </div>
            {may.safety && (
              <div className="flex max-w-[420px] flex-wrap gap-1.5">
                <input
                  aria-label="Add blocked tool pattern"
                  className="h-8 min-w-0 flex-[1_1_180px] rounded-md border border-[var(--input)] bg-[var(--card)] px-2.5 text-[12.5px] text-[var(--text)]"
                  value={newToolPat}
                  onChange={(e) => setNewToolPat(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addToolPattern(); } }}
                  placeholder="e.g. sandbox.export or actions.*"
                />
                <Button size="sm" variant="outline" onClick={addToolPattern}>Block pattern</Button>
              </div>
            )}
          </div>

          <div className="form-row-2">
            <AdminField label="Export DLP deny regex (blocks matching exports)">
              <input disabled={!may.safety} className="font-mono text-[12px]" value={form.export_deny_regex} onChange={(e) => set("export_deny_regex", e.target.value)} placeholder="e.g. (SSN|CONFIDENTIAL-RESTRICTED|\b\d{3}-\d{2}-\d{4}\b)" />
            </AdminField>
            <AdminField label="Test sample against DLP regex">
              <input value={dlpTestSample} onChange={(e) => setDlpTestSample(e.target.value)} placeholder="Paste sample text to test…" />
            </AdminField>
          </div>
          {dlpTestResult && (
            <div className="lbl">
              {!dlpTestResult.valid ? <span className="text-[var(--alert-ink)]">Invalid regex: {dlpTestResult.error}</span>
                : dlpTestSample ? (dlpTestResult.matched ? <Badge variant="destructive">MATCHED — Export would be BLOCKED</Badge> : <Badge variant="success">Clean — Export allowed</Badge>)
                : <span>Regex syntax valid.</span>}
            </div>
          )}
        </AdminCard>

        <AdminCard as="section">
          <AdminSectionHead icon={<Cpu size={16} />} title="Model Routing & Runtime Limits" />
          <div className="form-row-3">
            <AdminField label="Model provider">
              <select disabled={!may.models} value={form.model_provider} onChange={(e) => chooseProvider(e.target.value)}>
                <option value="">Environment default</option>
                <option value="openrouter">OpenRouter</option>
                <option value="bedrock">AWS Bedrock</option>
                <option value="scripted">Scripted (test)</option>
              </select>
            </AdminField>
            <AdminField label="Lead model" hint={form.model_provider ? "The default: it runs when someone picks no model." : undefined}>
              {defaultPicker("lead_model", form.model_provider ? null : "Environment default")}
            </AdminField>
            <AdminField label="Specialist model">
              {defaultPicker("specialist_model", "Same as lead model")}
            </AdminField>
          </div>
          <ModelPoolEditor
            provider={shownPool}
            onProvider={setPoolTab}
            pool={readPool(form, shownPool)}
            onChange={(pool) => set(poolKey(shownPool), JSON.stringify(pool))}
            lead={form.lead_model}
            specialist={form.specialist_model}
            unavailable={flagged.unavailable}
            unpriced={flagged.unpriced}
            disabled={!may.models}
          />
          <div className="form-row-2">
            <AdminField label="Agent thinking level" hint="Used unless someone picks another in a chat.">
              {thinkingPicker("lead_thinking_level")}
            </AdminField>
            <AdminField label="Helper thinking level" hint="For the helpers the agent hands work to.">
              {thinkingPicker("subagent_thinking_level")}
            </AdminField>
          </div>
          <div className="form-row-2">
            <AdminField label="Max turns per helper">
              <input type="number" required min={NUMBER_LIMITS.max_subagent_turns!.min} max={NUMBER_LIMITS.max_subagent_turns!.max} disabled={!may.models} value={form.max_subagent_turns} onChange={(e) => set("max_subagent_turns", e.target.value)} />
            </AdminField>
            <AdminField label="Helpers at once in one run">
              <input type="number" required min={NUMBER_LIMITS.max_concurrent_subagents!.min} max={NUMBER_LIMITS.max_concurrent_subagents!.max} disabled={!may.models} value={form.max_concurrent_subagents} onChange={(e) => set("max_concurrent_subagents", e.target.value)} />
            </AdminField>
          </div>
          <div className="form-row-3">
            <AdminField label="Default IFC label mode">
              <select disabled={!(may.safety || (may.models && may.relax))} value={form.default_label_mode} onChange={(e) => set("default_label_mode", e.target.value)}>
                <option value="per_person">per_person</option>
                <option value="strict">strict</option>
              </select>
            </AdminField>
            <AdminField label="Max task runtime (seconds)">
              <input type="number" required min={NUMBER_LIMITS.max_task_runtime_seconds!.min} max={NUMBER_LIMITS.max_task_runtime_seconds!.max} disabled={!may.models} value={form.max_task_runtime_seconds} onChange={(e) => set("max_task_runtime_seconds", e.target.value)} />
            </AdminField>
            <AdminField label="Max concurrent tasks / room">
              <input type="number" required min={NUMBER_LIMITS.max_concurrent_tasks_per_room!.min} max={NUMBER_LIMITS.max_concurrent_tasks_per_room!.max} disabled={!may.models} value={form.max_concurrent_tasks_per_room} onChange={(e) => set("max_concurrent_tasks_per_room", e.target.value)} />
            </AdminField>
          </div>
          <div className="form-row-2">
            <AdminField label="Firm-wide answer checking minimum">
              <select disabled={!may.models} value={form.verification_floor} onChange={(e) => set("verification_floor", e.target.value)}>
                <option value="off">Off (rooms choose)</option>
                <option value="on">Check every answer</option>
                <option value="required">Required before anything goes out</option>
              </select>
            </AdminField>
          </div>
        </AdminCard>

        <AdminCard as="section">
          <AdminSectionHead icon={<MessageSquareText size={16} />} title="Agent System Prompts" right={<span className="lbl">Takes effect on the next run · versioned &amp; audited</span>} />
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Agent roles">
            {PROMPT_ROLES.map((r) => (
              <AdminToggleChip key={r.id} role="tab" ariaSelected={r.id === activeMeta.id} selected={r.id === activeMeta.id} onClick={() => setActivePromptRole(r.id)}>
                {r.label}{form[promptKey(r.id)].trim() ? " · Custom" : ""}
              </AdminToggleChip>
            ))}
          </div>
          <label className="form-field gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="lbl font-semibold">{activeMeta.label} system prompt</span>
              <span className="lbl">{activePromptVal.length.toLocaleString()} / {MAX_SYSTEM_PROMPT_CHARS.toLocaleString()}</span>
            </div>
            <span className="lbl">{activeMeta.hint}</span>
            {activeMeta.group === "mode" && builtInModes[activeMeta.id] && !activePromptVal.trim() && (
              <div className="safe-note whitespace-pre-wrap">
                <strong>In use now (built in)</strong>{"\n"}{builtInModes[activeMeta.id]}
                {may.models && <>{"\n"}<button type="button" className="link-btn" onClick={() => set(activeField, builtInModes[activeMeta.id] ?? "")}>Edit these words</button></>}
              </div>
            )}
            <textarea
              rows={8}
              disabled={!may.models}
              maxLength={MAX_SYSTEM_PROMPT_CHARS}
              value={activePromptVal}
              onChange={(e) => set(activeField, e.target.value)}
              placeholder={
                activeMeta.group === "chat"
                  ? `No system prompt set for ${activeMeta.label}. Enter instructions to apply to every ${activeMeta.label} run…`
                  : activeMeta.group === "mode"
                    ? `Enter your own instructions for ${activeMeta.label} to use them instead of the built-in ones…`
                    : `Using built-in structured worker prompt for ${activeMeta.label}. Enter text to override…`
              }
              className="w-full resize-y rounded-lg border border-[var(--input)] bg-[var(--card)] px-3 py-2.5 font-mono text-[13px] leading-normal text-[var(--text)]"
            />
          </label>
          {may.models && activePromptVal.trim().length > 0 && (
            <div className="flex justify-end">
              <Button type="button" size="sm" variant="outline" onClick={() => set(activeField, "")}>Clear {activeMeta.label} prompt</Button>
            </div>
          )}
          {othersChanged && (
            <div className="safe-note" role="status">
              Someone else changed these settings while you were editing. The form shows the new settings with your edits kept. Check them before you save.
            </div>
          )}
          {(may.models || may.safety) && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-1.5">
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Audit reason for config change (optional)…" className={INLINE_INPUT_CLS} />
              <Button type="submit" variant="accent" disabled={savingConfig}>{savingConfig ? "Saving…" : "Apply guardrails & save"}</Button>
            </div>
          )}
        </AdminCard>
      </form>

      {may.keys && (
        <AdminCard as="section">
          <AdminSectionHead
            icon={<KeyRound size={16} />}
            title="OpenRouter Provider Credentials"
            right={orSecret && <Badge variant={orSecret.configured ? "success" : "secondary"}>{orSecret.configured ? `Configured (${orSecret.source}${orSecret.hint ? ` · ${orSecret.hint}` : ""})` : "Not configured"}</Badge>}
          />
          <p className="lbl m-0">Stored write-only with AES-256-GCM encryption at rest. Plaintext keys are never returned to browsers after saving.</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!openrouterKey.trim() || savingKey) return;
              const key = openrouterKey.trim();
              void runKeyOp(async () => { await api.setProviderSecret("openrouter", key); setOpenrouterKey(""); }, "Encrypted OpenRouter API key stored", "Could not store OpenRouter API key");
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input type="password" autoComplete="new-password" aria-label="OpenRouter API key" value={openrouterKey} onChange={(e) => setOpenrouterKey(e.target.value)} placeholder="sk-or-v1-…" className={INLINE_INPUT_CLS} />
            <Button type="submit" size="sm" variant="accent" disabled={!openrouterKey.trim() || savingKey}>{savingKey ? "Saving…" : "Save key"}</Button>
            {orSecret?.source === "stored" && (
              <Button type="button" size="sm" variant="outline" disabled={savingKey} onClick={() => void runKeyOp(() => api.deleteProviderSecret("openrouter"), "Cleared stored OpenRouter API key", "Could not clear key")}>
                Clear stored key
              </Button>
            )}
          </form>
        </AdminCard>
      )}

      {platformHistory.length > 0 && (
        <AdminDetailsBox summary={<><History size={14} /><span>Platform configuration version history ({platformHistory.length})</span></>}>
          <div className="mt-2.5 flex flex-col gap-1.5">
            {platformHistory.slice(0, 15).map((h) => (
              <div key={h.version} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-[9px] text-[12.5px]">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">v{h.version}</Badge>
                  <span>{h.lead_model || "default"}</span>
                  {h.actions_frozen && <Badge variant="destructive">Actions frozen</Badge>}
                  {h.verification_floor && h.verification_floor !== "off" && <Badge variant="accent">Check floor: {h.verification_floor}</Badge>}
                  {h.reason && <span className="lbl">{h.reason}</span>}
                </div>
                <span className="lbl">{h.changed_by || "system"}{h.created_at ? ` · ${dateTime(h.created_at)}` : ""}</span>
              </div>
            ))}
          </div>
        </AdminDetailsBox>
      )}
    </div>
  );
}
