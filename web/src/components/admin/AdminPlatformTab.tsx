import {
  AlertTriangle,
  Cpu,
  History,
  KeyRound,
  MessageSquareText,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  api,
  ApiError,
  type ConnectorConfig,
  type Division,
  type PlatformConfig,
  type ProviderSecretStatus,
  type Space,
} from "@/lib/api";
import { changedFields, rebaseForm, wholeNumberIn } from "@/lib/form-merge";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

const KNOWN_SERVERS = ["store1", "docs", "crm", "sandbox", "actions"];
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
  divisions: Division[];
  spaces: Space[];
  secrets?: Record<string, ProviderSecretStatus>;
  isPlatform: boolean;
  onChanged: () => void;
};

export function AdminPlatformTab({
  platform,
  platformHistory,
  connectors,
  divisions,
  spaces,
  secrets,
  isPlatform,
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

  // Connectors search & editor modal
  const [connSearch, setConnSearch] = useState("");
  const [connModal, setConnModal] = useState<{ editing?: ConnectorConfig } | null>(null);
  const [connSaving, setConnSaving] = useState(false);
  const [connSecretInput, setConnSecretInput] = useState("");
  const [connSecretBusy, setConnSecretBusy] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [connForm, setConnForm] = useState({
    server_id: "",
    display_name: "",
    url: "",
    description: "",
    instructions: "",
    access_mode: "read_only" as "read_only" | "read_write",
    auth_type: "broker_jwt" as "broker_jwt" | "bearer_secret" | "user_oauth" | "none",
    allow_shared_room_reads: false,
    enabled: true,
    rollout_scope: "global" as "global" | "divisions" | "spaces",
    allowed_divisions: [] as string[],
    allowed_spaces: [] as string[],
    replay_safe_tools: "",
    timeout_seconds: 30,
  });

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

  const filteredConnectors = useMemo(() => {
    const q = connSearch.trim().toLowerCase();
    if (!q) return connectors;
    return connectors.filter(
      (c) =>
        c.server_id.toLowerCase().includes(q) ||
        c.display_name.toLowerCase().includes(q) ||
        c.url.toLowerCase().includes(q),
    );
  }, [connectors, connSearch]);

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
    if (!isPlatform || savingConfig || !base) return;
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

  const openConnCreate = () => {
    setConnForm({
      server_id: "",
      display_name: "",
      url: "",
      description: "",
      instructions: "",
      access_mode: "read_only",
      auth_type: "bearer_secret",
      allow_shared_room_reads: false,
      enabled: true,
      rollout_scope: "global",
      allowed_divisions: [],
      allowed_spaces: [],
      replay_safe_tools: "",
      timeout_seconds: 30,
    });
    setConnSecretInput("");
    setConnModal({});
  };

  const openConnEdit = (c: ConnectorConfig) => {
    setConnForm({
      server_id: c.server_id,
      display_name: c.display_name,
      url: c.url,
      description: c.description ?? "",
      instructions: c.instructions ?? "",
      access_mode: c.access_mode ?? "read_only",
      auth_type: c.auth_type ?? "broker_jwt",
      allow_shared_room_reads: Boolean(c.allow_shared_room_reads),
      enabled: c.enabled,
      rollout_scope: c.rollout_scope,
      allowed_divisions: c.allowed_divisions ?? [],
      allowed_spaces: c.allowed_spaces ?? [],
      replay_safe_tools: (c.replay_safe_tools ?? []).join(", "),
      timeout_seconds: c.timeout_seconds ?? 30,
    });
    setConnSecretInput("");
    setConnModal({ editing: c });
  };

  const saveConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    const sid = connForm.server_id.trim().toLowerCase();
    if (!sid || !connForm.url.trim() || connSaving) return;
    setConnSaving(true);
    try {
      await api.saveConnector({
        server_id: sid,
        display_name: connForm.display_name.trim() || sid,
        url: connForm.url.trim(),
        description: connForm.description.trim(),
        instructions: connForm.instructions.trim(),
        access_mode: connForm.access_mode,
        auth_type: connForm.auth_type,
        allow_shared_room_reads: connForm.allow_shared_room_reads,
        enabled: connForm.enabled,
        rollout_scope: connForm.rollout_scope,
        allowed_divisions: connForm.allowed_divisions,
        allowed_spaces: connForm.allowed_spaces,
        replay_safe_tools: connForm.replay_safe_tools
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        timeout_seconds: Number(connForm.timeout_seconds) || 30,
      });
      if (connForm.auth_type === "bearer_secret" && connSecretInput.trim()) {
        await api.setConnectorSecret(sid, connSecretInput.trim());
        setConnSecretInput("");
      }
      toast.success(`Saved connector ${sid}`);
      setConnModal(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not save connector");
    } finally {
      setConnSaving(false);
    }
  };

  const clearConnectorSecret = async (serverId: string) => {
    if (connSecretBusy) return;
    setConnSecretBusy(true);
    try {
      await api.deleteConnectorSecret(serverId);
      setConnModal((prev) =>
        prev?.editing
          ? { editing: { ...prev.editing, has_secret: false, secret_hint: "" } }
          : prev,
      );
      toast.success(`Cleared bearer secret for ${serverId}`);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not clear connector secret");
    } finally {
      setConnSecretBusy(false);
    }
  };

  const refreshConnectorTools = async (serverId: string) => {
    if (refreshingId) return;
    setRefreshingId(serverId);
    try {
      const res = await api.refreshConnector(serverId);
      if (res.ok) {
        toast.success(`Synced ${res.tools.length} tool${res.tools.length === 1 ? "" : "s"} from ${serverId}`);
      } else {
        toast.error(`Refresh failed for ${serverId}: ${res.error || "unreachable"}`);
      }
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || `Could not refresh ${serverId}`);
    } finally {
      setRefreshingId(null);
    }
  };

  const deleteConnector = async (serverId: string) => {
    if (deletingId) return;
    setDeletingId(serverId);
    try {
      await api.deleteConnector(serverId);
      toast.success(`Deleted connector ${serverId}`);
      setConnModal(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || `Could not delete ${serverId}`);
    } finally {
      setDeletingId(null);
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
              cursor: isPlatform ? "pointer" : "default",
            }}
          >
            <input
              type="checkbox"
              disabled={!isPlatform}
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
                    disabled={!isPlatform}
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
                    {isPlatform && (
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
            {isPlatform && (
              <div style={{ display: "flex", gap: 6, maxWidth: 420 }}>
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
                    flex: 1,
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
                disabled={!isPlatform}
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
                disabled={!isPlatform}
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
                disabled={!isPlatform}
                value={form.lead_model}
                onChange={(e) => set("lead_model", e.target.value)}
                placeholder="anthropic/claude-sonnet-4"
              />
            </label>
            <label className="form-field">
              <span className="lbl">Specialist model</span>
              <input
                disabled={!isPlatform}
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
                disabled={!isPlatform}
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
                disabled={!isPlatform}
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
                disabled={!isPlatform}
                value={form.max_concurrent_tasks_per_room}
                onChange={(e) => set("max_concurrent_tasks_per_room", e.target.value)}
              />
            </label>
          </div>

          <div className="form-row-2">
            <label className="form-field">
              <span className="lbl">Firm-wide answer checking minimum</span>
              <select
                disabled={!isPlatform}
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
                    {isPlatform && (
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
                  disabled={!isPlatform}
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

              {isPlatform && currentVal.trim().length > 0 && (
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

              {isPlatform && (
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
                      flex: 1,
                      minWidth: 200,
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
      {isPlatform && (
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
                flex: 1,
                minWidth: 220,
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

      {/* MCP Connectors */}
      <section className="policy-card">
        <div className="admin-section-head">
          <h2 className="admin-section-title">
            <Plug size={16} /> MCP Tool Connectors ({connectors.length})
          </h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div className="admin-search-wrap" style={{ minWidth: 160 }}>
              <Search
                size={13}
                className="nav-search-icon"
                style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", color: "var(--muted-text)" }}
              />
              <input
                className="admin-search-input"
                value={connSearch}
                onChange={(e) => setConnSearch(e.target.value)}
                placeholder="Filter connectors…"
              />
            </div>
            {isPlatform && (
              <Button size="sm" variant="accent" onClick={openConnCreate}>
                <Plus size={12} /> Add connector
              </Button>
            )}
          </div>
        </div>

        <div className="admin-sublist" style={{ borderTop: 0, paddingTop: 0 }}>
          {filteredConnectors.length === 0 ? (
            <div className="lbl">
              No custom MCP connectors configured. Add any remote Streamable HTTP MCP server here
              — agents discover its tools automatically on the next run via <code>tool_search</code>.
            </div>
          ) : (
            filteredConnectors.map((c) => {
              const tools = c.catalog_tools ?? [];
              const accessMode = c.access_mode ?? "read_only";
              const authType = c.auth_type ?? "broker_jwt";
              const isRefreshing = refreshingId === c.server_id;
              return (
                <div
                  key={c.server_id}
                  className="admin-subrow"
                  style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}
                >
                  <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <strong>{c.display_name}</strong>
                        <code className="lbl">{c.server_id}</code>
                        <Badge variant={c.enabled ? "success" : "secondary"}>
                          {c.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                        <Badge variant="outline">{c.rollout_scope}</Badge>
                        <Badge variant={accessMode === "read_write" ? "accent" : "outline"}>
                          {accessMode === "read_write" ? "Read / Write" : "Read-only"}
                        </Badge>
                        <Badge variant="outline">
                          {authType === "bearer_secret"
                            ? c.has_secret
                              ? `Bearer secret (${c.secret_hint || "set"})`
                              : "Bearer secret (missing)"
                            : authType === "none"
                              ? "No auth"
                              : "Broker JWT"}
                        </Badge>
                        {c.catalog_error ? (
                          <Badge variant="destructive">Sync error</Badge>
                        ) : tools.length > 0 ? (
                          <Badge variant="secondary">
                            {tools.length} tool{tools.length === 1 ? "" : "s"}
                          </Badge>
                        ) : null}
                      </div>
                      {c.description && (
                        <div className="lbl" style={{ marginTop: 3, color: "var(--text)" }}>
                          {c.description}
                        </div>
                      )}
                      <div className="lbl" style={{ marginTop: 2 }}>
                        {c.url} · timeout {c.timeout_seconds}s
                        {c.catalog_synced_at ? ` · synced ${dateTime(c.catalog_synced_at)}` : ""}
                      </div>
                      {c.catalog_error && (
                        <div className="lbl" style={{ marginTop: 3, color: "var(--alert-ink)" }}>
                          Last refresh error: {c.catalog_error}
                        </div>
                      )}
                    </div>
                    {isPlatform && (
                      <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={Boolean(refreshingId)}
                          onClick={() => void refreshConnectorTools(c.server_id)}
                        >
                          <RefreshCw size={12} className={isRefreshing ? "spin" : undefined} />
                          {isRefreshing ? "Syncing…" : "Refresh tools"}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openConnEdit(c)}>
                          <Pencil size={12} /> Edit
                        </Button>
                      </div>
                    )}
                  </div>
                  {tools.length > 0 && (
                    <details className="lbl" style={{ paddingLeft: 2 }}>
                      <summary style={{ cursor: "pointer", userSelect: "none" }}>
                        Discovered tools ({tools.length})
                      </summary>
                      <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 6, paddingLeft: 10 }}>
                        {tools.map((t) => (
                          <div key={t.name} style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                            <code>{`${c.server_id}.${t.name}`}</code>
                            {t.description && <span>{t.description}</span>}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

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

      {/* Connector Modal */}
      {connModal && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="MCP Connector editor"
          onClick={() => setConnModal(null)}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>
                {connModal.editing
                  ? `Edit Connector · ${connModal.editing.server_id}`
                  : "Register MCP Connector"}
              </h2>
              <Button size="icon" variant="ghost" onClick={() => setConnModal(null)}>
                <X size={15} />
              </Button>
            </div>
            <form
              id="conn-editor-form"
              className="admin-modal-body"
              onSubmit={(e) => void saveConnector(e)}
            >
              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Server ID *</span>
                  <input
                    required
                    maxLength={24}
                    disabled={Boolean(connModal.editing)}
                    value={connForm.server_id}
                    onChange={(e) => setConnForm((f) => ({ ...f, server_id: e.target.value }))}
                    placeholder="bloomberg_mcp"
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Display name</span>
                  <input
                    value={connForm.display_name}
                    onChange={(e) =>
                      setConnForm((f) => ({ ...f, display_name: e.target.value }))
                    }
                    placeholder="Bloomberg Terminal Feed"
                  />
                </label>
              </div>
              <label className="form-field">
                <span className="lbl">Endpoint URL * (Streamable HTTP MCP)</span>
                <input
                  required
                  value={connForm.url}
                  onChange={(e) => setConnForm((f) => ({ ...f, url: e.target.value }))}
                  placeholder="https://mcp.internal.example/mcp"
                />
              </label>
              <label className="form-field">
                <span className="lbl">Description (shown to agents in the tool directory)</span>
                <input
                  value={connForm.description}
                  onChange={(e) => setConnForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="e.g. NetSuite ERP vendor invoices, POs, and GL balances"
                />
              </label>
              <label className="form-field">
                <span className="lbl">Agent instructions (optional usage guidance)</span>
                <textarea
                  rows={2}
                  value={connForm.instructions}
                  onChange={(e) => setConnForm((f) => ({ ...f, instructions: e.target.value }))}
                  placeholder="e.g. Always check purchase order match before posting a vendor bill."
                  style={{
                    width: "100%",
                    borderRadius: 6,
                    border: "1px solid var(--input)",
                    background: "var(--card)",
                    color: "var(--text)",
                    padding: "6px 10px",
                    fontSize: 12.5,
                    resize: "vertical",
                  }}
                />
              </label>
              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Access mode</span>
                  <select
                    value={connForm.access_mode}
                    onChange={(e) =>
                      setConnForm((f) => ({
                        ...f,
                        access_mode: e.target.value as "read_only" | "read_write",
                      }))
                    }
                  >
                    <option value="read_only">Read-only</option>
                    <option value="read_write">Read / Write (approval-gated by default)</option>
                  </select>
                </label>
                <label className="form-field">
                  <span className="lbl">Authentication</span>
                  <select
                    value={connForm.auth_type}
                    onChange={(e) =>
                      setConnForm((f) => ({
                        ...f,
                        auth_type: e.target.value as "broker_jwt" | "bearer_secret" | "user_oauth" | "none",
                      }))
                    }
                  >
                    <option value="bearer_secret">Bearer token (shared encrypted secret)</option>
                    <option value="user_oauth">Per-user OAuth / Personal token</option>
                    <option value="broker_jwt">Conclave Broker JWT (internal servers)</option>
                    <option value="none">No outbound auth header</option>
                  </select>
                </label>
              </div>
              {connForm.auth_type === "user_oauth" && (
                <label
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 8,
                    padding: "8px 10px",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                    background: "var(--surface-subtle)",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    style={{ marginTop: 2 }}
                    checked={connForm.allow_shared_room_reads}
                    onChange={(e) =>
                      setConnForm((f) => ({ ...f, allow_shared_room_reads: e.target.checked }))
                    }
                  />
                  <div>
                    <div className="lbl" style={{ fontWeight: 600 }}>
                      Allow reads inside shared rooms
                    </div>
                    <div className="lbl">
                      Keep unchecked (recommended) so users&apos; personal OAuth accounts (e.g. Outlook Calendar/Mail)
                      are only readable inside their Personal space and never spill into shared rooms.
                    </div>
                  </div>
                </label>
              )}
              {connForm.access_mode === "read_write" && (
                <div className="lbl" style={{ marginTop: -4 }}>
                  Non-replay-safe calls on Read / Write connectors require human approval unless
                  an explicit policy overrides them, and respect the platform action freeze.
                </div>
              )}
              {connForm.auth_type === "bearer_secret" && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    padding: "8px 10px",
                    borderRadius: 8,
                    border: "1px solid var(--line)",
                    background: "var(--surface-subtle)",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <span className="lbl" style={{ fontWeight: 600 }}>
                      Bearer secret (AES-256-GCM write-only)
                    </span>
                    {connModal.editing?.has_secret && (
                      <Badge variant="success">
                        Configured · {connModal.editing.secret_hint || "stored"}
                      </Badge>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input
                      type="password"
                      autoComplete="new-password"
                      aria-label="Connector bearer secret"
                      value={connSecretInput}
                      onChange={(e) => setConnSecretInput(e.target.value)}
                      placeholder={
                        connModal.editing?.has_secret
                          ? "Enter a new token to rotate secret…"
                          : "Paste API / MCP bearer token…"
                      }
                      style={{ flex: 1 }}
                    />
                    {connModal.editing?.has_secret && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={connSecretBusy}
                        onClick={() => void clearConnectorSecret(connModal.editing!.server_id)}
                      >
                        Clear secret
                      </Button>
                    )}
                  </div>
                </div>
              )}
              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Rollout scope</span>
                  <select
                    value={connForm.rollout_scope}
                    onChange={(e) =>
                      setConnForm((f) => ({ ...f, rollout_scope: e.target.value as any }))
                    }
                  >
                    <option value="global">Global</option>
                    <option value="divisions">Specific divisions</option>
                    <option value="spaces">Specific spaces</option>
                  </select>
                </label>
                <label className="form-field">
                  <span className="lbl">Timeout (seconds)</span>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={connForm.timeout_seconds}
                    onChange={(e) =>
                      setConnForm((f) => ({
                        ...f,
                        timeout_seconds: Number(e.target.value) || 30,
                      }))
                    }
                  />
                </label>
              </div>

              {connForm.rollout_scope === "divisions" && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {divisions.map((d) => {
                    const sel = connForm.allowed_divisions.includes(d.division_id);
                    return (
                      <button
                        key={d.division_id}
                        type="button"
                        className={cn("toggle-chip", sel && "is-selected")}
                        onClick={() =>
                          setConnForm((f) => ({
                            ...f,
                            allowed_divisions: sel
                              ? f.allowed_divisions.filter((x) => x !== d.division_id)
                              : [...f.allowed_divisions, d.division_id],
                          }))
                        }
                      >
                        {d.display_name}
                      </button>
                    );
                  })}
                </div>
              )}

              {connForm.rollout_scope === "spaces" && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {spaces.map((s) => {
                    const sel = connForm.allowed_spaces.includes(s.space_id);
                    return (
                      <button
                        key={s.space_id}
                        type="button"
                        className={cn("toggle-chip", sel && "is-selected")}
                        onClick={() =>
                          setConnForm((f) => ({
                            ...f,
                            allowed_spaces: sel
                              ? f.allowed_spaces.filter((x) => x !== s.space_id)
                              : [...f.allowed_spaces, s.space_id],
                          }))
                        }
                      >
                        {s.name}
                      </button>
                    );
                  })}
                </div>
              )}

              <label className="form-field">
                <span className="lbl">Replay-safe read tools (comma-separated)</span>
                <input
                  value={connForm.replay_safe_tools}
                  onChange={(e) =>
                    setConnForm((f) => ({ ...f, replay_safe_tools: e.target.value }))
                  }
                  placeholder="search, get"
                />
              </label>

              <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={connForm.enabled}
                  onChange={(e) => setConnForm((f) => ({ ...f, enabled: e.target.checked }))}
                />
                Connector enabled
              </label>
            </form>
            <div className="admin-modal-foot" style={{ justifyContent: "space-between" }}>
              <div>
                {connModal.editing && !KNOWN_SERVERS.includes(connModal.editing.server_id) && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={Boolean(deletingId) || connSaving}
                    onClick={() => void deleteConnector(connModal.editing!.server_id)}
                  >
                    <Trash2 size={12} />{" "}
                    {deletingId === connModal.editing.server_id ? "Deleting…" : "Delete connector"}
                  </Button>
                )}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <Button variant="outline" onClick={() => setConnModal(null)}>
                  Cancel
                </Button>
                <Button type="submit" form="conn-editor-form" variant="accent" disabled={connSaving}>
                  {connSaving ? "Saving…" : "Save connector"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
