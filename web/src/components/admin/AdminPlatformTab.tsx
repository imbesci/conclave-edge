import {
  AlertTriangle,
  Cpu,
  History,
  KeyRound,
  MessageSquareText,
  ShieldAlert,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  api,
  ApiError,
  type ConnectorConfig,
  type PlatformConfig,
  type ProviderSecretStatus,
} from "@/lib/api";
import { changedFields, rebaseForm, wholeNumberIn } from "@/lib/form-merge";
import { KNOWN_SERVERS } from "./AdminConnectorsTab";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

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
  prompt_lead: string;
  prompt_mode_sandbox: string;
  prompt_mode_research: string;
  prompt_mode_audit: string;
  prompt_researcher: string;
  prompt_reviewer: string;
  prompt_extractor: string;
  prompt_checker: string;
  prompt_watcher: string;
};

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
  prompt_lead: p.system_prompts?.lead ?? "",
  prompt_mode_sandbox: p.system_prompts?.mode_sandbox ?? "",
  prompt_mode_research: p.system_prompts?.mode_research ?? "",
  prompt_mode_audit: p.system_prompts?.mode_audit ?? "",
  prompt_researcher: p.system_prompts?.researcher ?? "",
  prompt_reviewer: p.system_prompts?.reviewer ?? "",
  prompt_extractor: p.system_prompts?.extractor ?? "",
  prompt_checker: p.system_prompts?.checker ?? "",
  prompt_watcher: p.system_prompts?.watcher ?? "",
});
const EMPTY_PLATFORM = platformForm({});

/** The limits core holds these to. */
const NUMBER_LIMITS: Partial<Record<keyof PlatformForm, { label: string; min: number; max: number }>> = {
  max_task_runtime_seconds: { label: "Max task runtime", min: 30, max: 14400 },
  max_concurrent_tasks_per_room: { label: "Max concurrent tasks per room", min: 1, max: 50 },
};

type AdminPlatformTabProps = {
  platform?: PlatformConfig;
  platformHistory: PlatformConfig[];
  connectors: ConnectorConfig[];
  secrets?: Record<string, ProviderSecretStatus>;
  /** What this person may change here; the rest is shown but locked. */
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  onChanged: () => void;
};

export function AdminPlatformTab({
  platform,
  platformHistory,
  connectors,
  secrets,
  may,
  onChanged,
}: AdminPlatformTabProps) {
  const [form, setForm] = useState<PlatformForm>(EMPTY_PLATFORM);
  /** The settings the form was last filled with: what counts as this person's change is judged against them. */
  const baseRef = useRef<{ version: number; form: PlatformForm } | null>(null);
  const formRef = useRef(form);
  formRef.current = form;
  const [othersChanged, setOthersChanged] = useState(false);
  const set = <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) =>
    setForm((f) => ({ ...f, [field]: value }));
  const disabledServers = form.disabled_servers;
  const disabledTools = form.disabled_tools;
  const exportDenyRegex = form.export_deny_regex;
  const [newToolPat, setNewToolPat] = useState("");
  const [dlpTestSample, setDlpTestSample] = useState("");
  /** The words each mode uses until an admin writes others, by prompt id. */
  const [builtInModes, setBuiltInModes] = useState<Record<string, string>>({});
  useEffect(() => {
    api
      .agentModes()
      .then((modes) => setBuiltInModes(Object.fromEntries(modes.map((m) => [`mode_${m.id}`, m.instructions]))))
      .catch(() => undefined);
  }, []);
  const [activePromptRole, setActivePromptRole] = useState<PromptRoleId>("lead");
  const [reason, setReason] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  // OpenRouter write-only secret
  const [openrouterKey, setOpenrouterKey] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  /** Take over newer settings. Edits that aren't saved yet stay in the form. Gives whether someone else's change came in. */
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

  useEffect(() => {
    if (platform && takeOver(platform)) setOthersChanged(true);
  }, [platform, takeOver]);

  const allServerChoices = useMemo(() => {
    const set = new Set<string>(KNOWN_SERVERS);
    for (const c of connectors) set.add(c.server_id);
    for (const d of disabledServers) set.add(d);
    return [...set];
  }, [connectors, disabledServers]);

  const dlpTestResult = useMemo(() => {
    if (!exportDenyRegex.trim()) return null;
    try {
      const re = new RegExp(exportDenyRegex);
      if (!dlpTestSample) return { valid: true, matched: false };
      return { valid: true, matched: re.test(dlpTestSample) };
    } catch (err) {
      return { valid: false, error: (err as Error).message };
    }
  }, [exportDenyRegex, dlpTestSample]);

  const toggleServer = (srv: string) => {
    set(
      "disabled_servers",
      disabledServers.includes(srv) ? disabledServers.filter((x) => x !== srv) : [...disabledServers, srv],
    );
  };

  const addToolPattern = () => {
    const pat = newToolPat.trim();
    if (!pat) return;
    if (!disabledTools.includes(pat)) {
      set("disabled_tools", [...disabledTools, pat]);
    }
    setNewToolPat("");
  };

  const savePlatformConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const base = baseRef.current;
    if (!(may.models || may.safety) || savingConfig || !base) return;
    const changed = changedFields(base.form, form);
    if (changed.length === 0) {
      toast.info("Nothing has changed.");
      return;
    }
    const body: Record<string, unknown> = {};
    const promptPatch: Record<string, string> = {};
    for (const field of changed) {
      const value = form[field];
      if (field.startsWith("prompt_")) {
        const roleId = field.slice("prompt_".length);
        const textVal = String(value);
        if (textVal.length > MAX_SYSTEM_PROMPT_CHARS) {
          toast.error(`${roleId} system prompt cannot exceed ${MAX_SYSTEM_PROMPT_CHARS.toLocaleString()} characters.`);
          return;
        }
        promptPatch[roleId] = textVal.trim() ? textVal : "";
        continue;
      }
      const limit = NUMBER_LIMITS[field];
      if (limit) {
        const n = wholeNumberIn(String(value), limit.min, limit.max);
        if (n === null) {
          toast.error(`${limit.label} must be a whole number from ${limit.min} to ${limit.max}.`);
          return;
        }
        body[field] = n;
      } else body[field] = typeof value === "string" ? value.trim() : value;
    }
    if (Object.keys(promptPatch).length > 0) {
      body.system_prompts = promptPatch;
    }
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
        reason: reason.trim() || "Updated via Admin & Policy Console",
      });
      const fresh = platformForm(saved);
      // Anything edited while this was saving stays an edit.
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

  const saveOpenRouterKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openrouterKey.trim() || savingKey) return;
    setSavingKey(true);
    try {
      await api.setProviderSecret("openrouter", openrouterKey.trim());
      setOpenrouterKey("");
      toast.success("Encrypted OpenRouter API key stored");
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not store OpenRouter API key");
    } finally {
      setSavingKey(false);
    }
  };

  const clearOpenRouterKey = async () => {
    setSavingKey(true);
    try {
      await api.deleteProviderSecret("openrouter");
      toast.success("Cleared stored OpenRouter API key");
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not clear key");
    } finally {
      setSavingKey(false);
    }
  };

  const orSecret = secrets?.openrouter;

  return (
    <div
      data-testid="conclave-admin-platform-tab"
      style={{ display: "flex", flexDirection: "column", gap: 16 }}
    >
      {/* Emergency Kill-Switches & Platform Config Form */}
      <form
        onSubmit={(e) => void savePlatformConfig(e)}
        style={{ display: "flex", flexDirection: "column", gap: 14 }}
      >
        <section
          className={cn(
            "policy-card",
            form.actions_frozen && "is-danger",
          )}
        >
          <div className="admin-section-head">
            <h2 className="admin-section-title">
              <ShieldAlert size={16} /> Emergency Kill-Switches &amp; Export Guardrails
            </h2>
            {platform && <Badge variant="outline">Config v{platform.version}</Badge>}
          </div>

          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 12px",
              borderRadius: 8,
              border: "1px solid var(--line)",
              background: form.actions_frozen ? "var(--alert-bg)" : "var(--surface-subtle)",
              cursor: may.safety ? "pointer" : "default",
            }}
          >
            <input
              type="checkbox"
              disabled={!may.safety}
              checked={form.actions_frozen}
              onChange={(e) => set("actions_frozen", e.target.checked)}
            />
            <div>
              <strong style={{ fontSize: 13.5 }}>Freeze all outbound action tools</strong>
              <div className="lbl">
                Immediately hard-blocks <code>actions.*</code> (such as external email sends)
                across every space before approval rules run.
              </div>
            </div>
          </label>

          {/* Disabled Servers */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="lbl" style={{ fontWeight: 600 }}>
              Disabled MCP servers (click to toggle block)
            </span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {allServerChoices.map((srv) => {
                const blocked = disabledServers.includes(srv);
                return (
                  <button
                    key={srv}
                    type="button"
                    disabled={!may.safety}
                    className={cn("toggle-chip", blocked && "is-blocked")}
                    onClick={() => toggleServer(srv)}
                  >
                    {blocked && <AlertTriangle size={11} />}
                    {srv}
                    {blocked ? " (blocked)" : ""}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Blocked Tool Patterns */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span className="lbl" style={{ fontWeight: 600 }}>
              Blocked tool patterns (glob wildcards supported)
            </span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {disabledTools.length === 0 ? (
                <span className="lbl">No specific tool patterns blocked.</span>
              ) : (
                disabledTools.map((pat) => (
                  <span key={pat} className="admin-tag-chip is-danger">
                    {pat}
                    {may.safety && (
                      <button
                        type="button"
                        className="admin-tag-rm"
                        aria-label={`Unblock ${pat}`}
                        onClick={() =>
                          set("disabled_tools", disabledTools.filter((x) => x !== pat))
                        }
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>
            {may.safety && (
              <div style={{ display: "flex", gap: 6, maxWidth: 420, flexWrap: "wrap" }}>
                <input
                  aria-label="Add blocked tool pattern"
                  value={newToolPat}
                  onChange={(e) => setNewToolPat(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addToolPattern();
                    }
                  }}
                  placeholder="e.g. sandbox.export or actions.*"
                  style={{
                    flex: "1 1 180px",
                    minWidth: 0,
                    height: 32,
                    borderRadius: 6,
                    border: "1px solid var(--input)",
                    background: "var(--card)",
                    color: "var(--text)",
                    padding: "0 10px",
                    fontSize: 12.5,
                  }}
                />
                <Button size="sm" variant="outline" onClick={addToolPattern}>
                  Block pattern
                </Button>
              </div>
            )}
          </div>

          {/* Export DLP Regex + live tester */}
          <div className="form-row-2">
            <label className="form-field">
              <span className="lbl">Export DLP deny regex (blocks matching exports)</span>
              <input
                disabled={!may.safety}
                value={exportDenyRegex}
                onChange={(e) => set("export_deny_regex", e.target.value)}
                placeholder="e.g. (SSN|CONFIDENTIAL-RESTRICTED|\b\d{3}-\d{2}-\d{4}\b)"
                style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}
              />
            </label>
            <label className="form-field">
              <span className="lbl">Test sample against DLP regex</span>
              <input
                value={dlpTestSample}
                onChange={(e) => setDlpTestSample(e.target.value)}
                placeholder="Paste sample text to test…"
              />
            </label>
          </div>
          {dlpTestResult && (
            <div className="lbl">
              {!dlpTestResult.valid ? (
                <span style={{ color: "var(--alert-ink)" }}>
                  Invalid regex: {dlpTestResult.error}
                </span>
              ) : dlpTestSample ? (
                dlpTestResult.matched ? (
                  <Badge variant="destructive">MATCHED — Export would be BLOCKED</Badge>
                ) : (
                  <Badge variant="success">Clean — Export allowed</Badge>
                )
              ) : (
                <span>Regex syntax valid.</span>
              )}
            </div>
          )}
        </section>

        {/* Model Routing & Runtime Limits */}
        <section className="policy-card">
          <div className="admin-section-head">
            <h2 className="admin-section-title">
              <Cpu size={16} /> Model Routing &amp; Runtime Limits
            </h2>
          </div>

          <div className="form-row-3">
            <label className="form-field">
              <span className="lbl">Model provider</span>
              <select
                disabled={!may.models}
                value={form.model_provider}
                onChange={(e) => set("model_provider", e.target.value)}
              >
                <option value="">Environment default</option>
                <option value="openrouter">OpenRouter</option>
                <option value="bedrock">AWS Bedrock</option>
                <option value="scripted">Scripted (test)</option>
              </select>
            </label>
            <label className="form-field">
              <span className="lbl">Lead model</span>
              <input
                disabled={!may.models}
                value={form.lead_model}
                onChange={(e) => set("lead_model", e.target.value)}
                placeholder="anthropic/claude-sonnet-4"
              />
            </label>
            <label className="form-field">
              <span className="lbl">Specialist model</span>
              <input
                disabled={!may.models}
                value={form.specialist_model}
                onChange={(e) => set("specialist_model", e.target.value)}
                placeholder="anthropic/claude-sonnet-4"
              />
            </label>
          </div>

          <div className="form-row-3">
            <label className="form-field">
              <span className="lbl">Default IFC label mode</span>
              <select
                disabled={!(may.safety || (may.models && may.relax))}
                value={form.default_label_mode}
                onChange={(e) => set("default_label_mode", e.target.value)}
              >
                <option value="per_person">per_person</option>
                <option value="strict">strict</option>
              </select>
            </label>
            <label className="form-field">
              <span className="lbl">Max task runtime (seconds)</span>
              <input
                type="number"
                required
                min={NUMBER_LIMITS.max_task_runtime_seconds!.min}
                max={NUMBER_LIMITS.max_task_runtime_seconds!.max}
                disabled={!may.models}
                value={form.max_task_runtime_seconds}
                onChange={(e) => set("max_task_runtime_seconds", e.target.value)}
              />
            </label>
            <label className="form-field">
              <span className="lbl">Max concurrent tasks / room</span>
              <input
                type="number"
                required
                min={NUMBER_LIMITS.max_concurrent_tasks_per_room!.min}
                max={NUMBER_LIMITS.max_concurrent_tasks_per_room!.max}
                disabled={!may.models}
                value={form.max_concurrent_tasks_per_room}
                onChange={(e) => set("max_concurrent_tasks_per_room", e.target.value)}
              />
            </label>
          </div>

          <div className="form-row-2">
            <label className="form-field">
              <span className="lbl">Firm-wide answer checking minimum</span>
              <select
                disabled={!may.models}
                value={form.verification_floor}
                onChange={(e) => set("verification_floor", e.target.value)}
              >
                <option value="off">Off (rooms choose)</option>
                <option value="on">Check every answer</option>
                <option value="required">Required before anything goes out</option>
              </select>
            </label>
          </div>
        </section>

        {/* Agent System Prompts */}
        {(() => {
          const activeMeta = PROMPT_ROLES.find((r) => r.id === activePromptRole) ?? PROMPT_ROLES[0];
          const field = promptKey(activeMeta.id);
          const currentVal = form[field];
          return (
            <section className="policy-card">
              <div className="admin-section-head">
                <h2 className="admin-section-title">
                  <MessageSquareText size={16} /> Agent System Prompts
                </h2>
                <span className="lbl">Takes effect on the next run · versioned &amp; audited</span>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }} role="tablist" aria-label="Agent roles">
                {PROMPT_ROLES.map((r) => {
                  const hasCustom = form[promptKey(r.id)].trim().length > 0;
                  const active = r.id === activeMeta.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={cn("toggle-chip", active && "is-active")}
                      style={
                        active
                          ? {
                              borderColor: "var(--accent)",
                              background: "var(--accent-soft, rgba(59, 130, 246, 0.12))",
                              fontWeight: 600,
                            }
                          : undefined
                      }
                      onClick={() => setActivePromptRole(r.id)}
                    >
                      {r.label}
                      {hasCustom ? " · Custom" : ""}
                    </button>
                  );
                })}
              </div>

              <label className="form-field" style={{ gap: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <span className="lbl" style={{ fontWeight: 600 }}>
                    {activeMeta.label} system prompt
                  </span>
                  <span className="lbl">
                    {currentVal.length.toLocaleString()} / {MAX_SYSTEM_PROMPT_CHARS.toLocaleString()}
                  </span>
                </div>
                <span className="lbl">{activeMeta.hint}</span>
                {activeMeta.group === "mode" && builtInModes[activeMeta.id] && !currentVal.trim() && (
                  <div className="safe-note" style={{ whiteSpace: "pre-wrap" }}>
                    <strong>In use now (built in)</strong>
                    {"\n"}
                    {builtInModes[activeMeta.id]}
                    {may.models && (
                      <>
                        {"\n"}
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => set(field, builtInModes[activeMeta.id] ?? "")}
                        >
                          Edit these words
                        </button>
                      </>
                    )}
                  </div>
                )}
                <textarea
                  rows={8}
                  disabled={!may.models}
                  maxLength={MAX_SYSTEM_PROMPT_CHARS}
                  value={currentVal}
                  onChange={(e) => set(field, e.target.value)}
                  placeholder={
                    activeMeta.group === "chat"
                      ? `No system prompt set for ${activeMeta.label}. Enter instructions to apply to every ${activeMeta.label} run…`
                      : activeMeta.group === "mode"
                        ? `Enter your own instructions for ${activeMeta.label} to use them instead of the built-in ones…`
                        : `Using built-in structured worker prompt for ${activeMeta.label}. Enter text to override…`
                  }
                  style={{
                    width: "100%",
                    borderRadius: 8,
                    border: "1px solid var(--input)",
                    background: "var(--card)",
                    color: "var(--text)",
                    padding: "10px 12px",
                    fontSize: 13,
                    fontFamily: "var(--font-mono)",
                    lineHeight: 1.5,
                    resize: "vertical",
                  }}
                />
              </label>

              {may.models && currentVal.trim().length > 0 && (
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => set(field, "")}
                  >
                    Clear {activeMeta.label} prompt
                  </Button>
                </div>
              )}

              {othersChanged && (
                <div className="safe-note" role="status">
                  Someone else changed these settings while you were editing. The form shows the new settings with your edits
                  kept. Check them before you save.
                </div>
              )}

              {(may.models || may.safety) && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    paddingTop: 6,
                    borderTop: "1px solid var(--line)",
                  }}
                >
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Audit reason for config change (optional)…"
                    style={{
                      flex: "1 1 180px",
                      minWidth: 0,
                      height: 34,
                      borderRadius: 8,
                      border: "1px solid var(--input)",
                      background: "var(--card)",
                      color: "var(--text)",
                      padding: "0 10px",
                      fontSize: 13,
                    }}
                  />
                  <Button type="submit" variant="accent" disabled={savingConfig}>
                    {savingConfig ? "Saving…" : "Apply guardrails & save"}
                  </Button>
                </div>
              )}
            </section>
          );
        })()}
      </form>

      {/* OpenRouter API Key (Write-only AES-256-GCM) */}
      {may.keys && (
        <section className="policy-card">
          <div className="admin-section-head">
            <h2 className="admin-section-title">
              <KeyRound size={16} /> OpenRouter Provider Credentials
            </h2>
            {orSecret && (
              <Badge variant={orSecret.configured ? "success" : "secondary"}>
                {orSecret.configured
                  ? `Configured (${orSecret.source}${orSecret.hint ? ` · ${orSecret.hint}` : ""})`
                  : "Not configured"}
              </Badge>
            )}
          </div>
          <p className="lbl" style={{ margin: 0 }}>
            Stored write-only with AES-256-GCM encryption at rest. Plaintext keys are never
            returned to browsers after saving.
          </p>
          <form
            onSubmit={(e) => void saveOpenRouterKey(e)}
            style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
          >
            <input
              type="password"
              autoComplete="new-password"
              aria-label="OpenRouter API key"
              value={openrouterKey}
              onChange={(e) => setOpenrouterKey(e.target.value)}
              placeholder="sk-or-v1-…"
              style={{
                flex: "1 1 180px",
                minWidth: 0,
                height: 34,
                borderRadius: 8,
                border: "1px solid var(--input)",
                background: "var(--card)",
                color: "var(--text)",
                padding: "0 10px",
                fontSize: 13,
              }}
            />
            <Button
              type="submit"
              size="sm"
              variant="accent"
              disabled={!openrouterKey.trim() || savingKey}
            >
              {savingKey ? "Saving…" : "Save key"}
            </Button>
            {orSecret?.source === "stored" && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingKey}
                onClick={() => void clearOpenRouterKey()}
              >
                Clear stored key
              </Button>
            )}
          </form>
        </section>
      )}

      {/* Config Version History */}
      {platformHistory.length > 0 && (
        <details className="admin-pipeline-box">
          <summary>
            <History size={14} />
            <span>Platform configuration version history ({platformHistory.length})</span>
          </summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
            {platformHistory.slice(0, 15).map((h) => (
              <div key={h.version} className="admin-history-row">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Badge variant="outline">v{h.version}</Badge>
                  <span>{h.lead_model || "default"}</span>
                  {h.actions_frozen && <Badge variant="destructive">Actions frozen</Badge>}
                  {h.verification_floor && h.verification_floor !== "off" && (
                    <Badge variant="accent">Check floor: {h.verification_floor}</Badge>
                  )}
                  {h.reason && <span className="lbl">{h.reason}</span>}
                </div>
                <span className="lbl">
                  {h.changed_by || "system"}
                  {h.created_at ? ` · ${dateTime(h.created_at)}` : ""}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

    </div>
  );
}
