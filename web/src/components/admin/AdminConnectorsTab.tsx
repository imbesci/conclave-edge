import { Pencil, Plug, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type ConnectorConfig, type Division, type Space } from "@/lib/api";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { FileSourcesSection } from "./FileSourcesSection";

/** The tool servers Conclave ships with. They can be turned off, not deleted. */
export const KNOWN_SERVERS = ["store1", "docs", "crm", "sandbox", "actions"];

type AdminConnectorsTabProps = {
  connectors: ConnectorConfig[];
  divisions: Division[];
  spaces: Space[];
  /** Whether this person may change them; others only see how they are set up. */
  mayEdit: boolean;
  onChanged: () => void;
};

/** What Conclave can reach outside itself: where files come from, and the tools agents can use. */
export function AdminConnectorsTab({ connectors, divisions, spaces, mayEdit, onChanged }: AdminConnectorsTabProps) {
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

  return (
    <div data-testid="conclave-admin-connectors-tab" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {mayEdit && <FileSourcesSection />}

      {/* MCP Connectors */}
      <section className="policy-card">
        <div className="admin-section-head">
          <h2 className="admin-section-title">
            <Plug size={16} /> Tools for agents ({connectors.length})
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
            {mayEdit && (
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
                    {mayEdit && (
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
