import { Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type ConnectorConfig, type Division, type Space } from "@/lib/api";
import { dateTime } from "@/lib/utils";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import { AdminField, AdminSubRow, AdminToggle, AdminToggleChip } from "./AdminPrimitives";
import { FileSourcesSection } from "./FileSourcesSection";

/** The tool servers Conclave ships with. They can be turned off, not deleted. */
export const KNOWN_SERVERS = ["store1", "docs", "crm", "sandbox", "actions"];

type AdminConnectorsTabProps = {
  connectors: ConnectorConfig[];
  divisions: Division[];
  spaces: Space[];
  mayEdit: boolean;
  onChanged: () => void;
};

type ConnectorForm = {
  server_id: string;
  display_name: string;
  url: string;
  description: string;
  instructions: string;
  access_mode: "read_only" | "read_write";
  auth_type: "broker_jwt" | "bearer_secret" | "user_oauth" | "none";
  allow_shared_room_reads: boolean;
  enabled: boolean;
  rollout_scope: "global" | "divisions" | "spaces";
  allowed_divisions: string[];
  allowed_spaces: string[];
  replay_safe_tools: string;
  read_only_tools: string;
  label_groups: string;
  is_public_data: boolean;
  timeout_seconds: number;
};

const EMPTY_CONN: ConnectorForm = {
  server_id: "", display_name: "", url: "", description: "", instructions: "",
  access_mode: "read_only", auth_type: "bearer_secret", allow_shared_room_reads: false,
  enabled: true, rollout_scope: "global", allowed_divisions: [], allowed_spaces: [],
  replay_safe_tools: "", read_only_tools: "", label_groups: "", is_public_data: false, timeout_seconds: 30,
};

export function AdminConnectorsTab({ connectors, divisions, spaces, mayEdit, onChanged }: AdminConnectorsTabProps) {
  const [connSearch, setConnSearch] = useState("");
  const [connModal, setConnModal] = useState<{ editing?: ConnectorConfig } | null>(null);
  const [connSaving, setConnSaving] = useState(false);
  const [connSecretInput, setConnSecretInput] = useState("");
  const [connSecretBusy, setConnSecretBusy] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [connForm, setConnForm] = useState<ConnectorForm>(EMPTY_CONN);

  const filteredConnectors = useMemo(() => {
    const q = connSearch.trim().toLowerCase();
    return q ? connectors.filter((c) => [c.server_id, c.display_name, c.url].some((s) => s.toLowerCase().includes(q))) : connectors;
  }, [connectors, connSearch]);

  const openConnEdit = (c?: ConnectorConfig) => {
    setConnForm(c ? {
      server_id: c.server_id, display_name: c.display_name, url: c.url, description: c.description ?? "",
      instructions: c.instructions ?? "", access_mode: c.access_mode ?? "read_only", auth_type: c.auth_type ?? "broker_jwt",
      allow_shared_room_reads: Boolean(c.allow_shared_room_reads), enabled: c.enabled, rollout_scope: c.rollout_scope,
      allowed_divisions: c.allowed_divisions ?? [], allowed_spaces: c.allowed_spaces ?? [],
      replay_safe_tools: (c.replay_safe_tools ?? []).join(", "),
      read_only_tools: (c.read_only_tools ?? []).join(", "),
      label_groups: (c.label_groups ?? []).join(", "),
      is_public_data: Boolean(c.is_public_data),
      timeout_seconds: c.timeout_seconds ?? 30,
    } : EMPTY_CONN);
    setConnSecretInput("");
    setConnModal(c ? { editing: c } : {});
  };

  const saveConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    const sid = connForm.server_id.trim().toLowerCase();
    if (!sid || !connForm.url.trim() || connSaving) return;
    setConnSaving(true);
    try {
      await api.saveConnector({
        server_id: sid, display_name: connForm.display_name.trim() || sid, url: connForm.url.trim(),
        description: connForm.description.trim(), instructions: connForm.instructions.trim(),
        access_mode: connForm.access_mode, auth_type: connForm.auth_type,
        allow_shared_room_reads: connForm.allow_shared_room_reads, enabled: connForm.enabled,
        rollout_scope: connForm.rollout_scope, allowed_divisions: connForm.allowed_divisions, allowed_spaces: connForm.allowed_spaces,
        replay_safe_tools: connForm.replay_safe_tools.split(",").map((s) => s.trim()).filter(Boolean),
        read_only_tools: connForm.read_only_tools.split(",").map((s) => s.trim()).filter(Boolean),
        label_groups: connForm.label_groups.split(",").map((s) => s.trim()).filter(Boolean),
        is_public_data: connForm.is_public_data,
        timeout_seconds: Number(connForm.timeout_seconds) || 30,
      });
      if (connForm.auth_type === "bearer_secret" && connSecretInput.trim()) {
        await api.setConnectorSecret(sid, connSecretInput.trim());
        setConnSecretInput("");
      }
      toast.success(`Saved connector ${sid}`);
      setConnModal(null);
      onChanged();
    } catch (err) { toast.error((err as Error).message || "Could not save connector"); }
    finally { setConnSaving(false); }
  };

  const clearConnectorSecret = async (serverId: string) => {
    if (connSecretBusy) return;
    setConnSecretBusy(true);
    try {
      await api.deleteConnectorSecret(serverId);
      setConnModal((prev) => (prev?.editing ? { editing: { ...prev.editing, has_secret: false, secret_hint: "" } } : prev));
      toast.success(`Cleared bearer secret for ${serverId}`);
      onChanged();
    } catch (err) { toast.error((err as Error).message || "Could not clear connector secret"); }
    finally { setConnSecretBusy(false); }
  };

  const refreshConnectorTools = async (serverId: string) => {
    if (refreshingId) return;
    setRefreshingId(serverId);
    try {
      const res = await api.refreshConnector(serverId);
      if (res.ok) toast.success(`Synced ${res.tools.length} tool${res.tools.length === 1 ? "" : "s"} from ${serverId}`);
      else toast.error(`Refresh failed for ${serverId}: ${res.error || "unreachable"}`);
      onChanged();
    } catch (err) { toast.error((err as Error).message || `Could not refresh ${serverId}`); }
    finally { setRefreshingId(null); }
  };

  const deleteConnector = async (serverId: string) => {
    if (deletingId) return;
    setDeletingId(serverId);
    try { await api.deleteConnector(serverId); toast.success(`Deleted connector ${serverId}`); setConnModal(null); onChanged(); }
    catch (err) { toast.error((err as Error).message || `Could not delete ${serverId}`); }
    finally { setDeletingId(null); }
  };

  const toggleScope = (field: "allowed_divisions" | "allowed_spaces", id: string) =>
    setConnForm((f) => ({ ...f, [field]: f[field].includes(id) ? f[field].filter((x) => x !== id) : [...f[field], id] }));

  return (
    <div data-testid="conclave-admin-connectors-tab" className="flex flex-col gap-4">
      {mayEdit && <FileSourcesSection />}

      <section className="page-sec">
        <div className="page-sec-head">
          <h2 className="page-sec-title">Tools for agents</h2>
          <div className="flex flex-wrap items-center gap-2">
            {connectors.length > 8 && (
              <div className="page-search">
                <Search size={14} />
                <input aria-label="Find a connector" value={connSearch} onChange={(e) => setConnSearch(e.target.value)} placeholder="Find a connector…" />
              </div>
            )}
            {mayEdit && <Button size="sm" variant="outline" onClick={() => openConnEdit()}><Plus size={13} /> Add connector</Button>}
          </div>
        </div>

        <div className="flex flex-col gap-[7px]">
          {filteredConnectors.length === 0 ? (
            <div className="row-list">
              <div className="list-row lbl">
                {connSearch.trim() ? "No connector matches." : "None yet. Add an MCP server by its address, and agents can use its tools from their next run."}
              </div>
            </div>
          ) : filteredConnectors.map((c) => {
            const tools = c.catalog_tools ?? [];
            const accessMode = c.access_mode ?? "read_only";
            const authType = c.auth_type ?? "broker_jwt";
            const isRefreshing = refreshingId === c.server_id;
            return (
              <AdminSubRow key={c.server_id} className="flex-col items-stretch gap-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-[1_1_220px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <strong>{c.display_name}</strong>
                      <code className="lbl">{c.server_id}</code>
                      <Badge variant={c.enabled ? "success" : "secondary"}>{c.enabled ? "Enabled" : "Disabled"}</Badge>
                      <Badge variant="outline">{c.rollout_scope}</Badge>
                      <Badge variant={accessMode === "read_write" ? "accent" : "outline"}>{accessMode === "read_write" ? "Read / Write" : "Read-only"}</Badge>
                      <Badge variant="outline">
                        {authType === "bearer_secret" ? (c.has_secret ? `Bearer secret (${c.secret_hint || "set"})` : "Bearer secret (missing)") : authType === "user_oauth" ? "Per-user OAuth" : authType === "none" ? "No auth" : "Broker JWT"}
                      </Badge>
                      {(c.label_groups ?? []).length > 0 ? (
                        <Badge variant="outline">Groups: {(c.label_groups ?? []).join(", ")}</Badge>
                      ) : c.is_public_data ? (
                        <Badge variant="secondary">Public data</Badge>
                      ) : null}
                      {c.catalog_error ? <Badge variant="destructive">Sync error</Badge> : tools.length > 0 ? <Badge variant="secondary">{tools.length} tool{tools.length === 1 ? "" : "s"}</Badge> : null}
                    </div>
                    {c.description && <div className="lbl mt-[3px] text-[var(--text)]">{c.description}</div>}
                    <div className="lbl mt-0.5 [overflow-wrap:anywhere]">
                      {c.url} · timeout {c.timeout_seconds}s{c.catalog_synced_at ? ` · synced ${dateTime(c.catalog_synced_at)}` : ""}
                    </div>
                    {c.catalog_error && <div className="lbl mt-[3px] text-[var(--alert-ink)]">Last refresh error: {c.catalog_error}</div>}
                  </div>
                  {mayEdit && (
                    <div className="flex max-w-full flex-wrap items-center gap-1">
                      <Button size="sm" variant="outline" disabled={Boolean(refreshingId)} onClick={() => void refreshConnectorTools(c.server_id)}>
                        <RefreshCw size={12} className={isRefreshing ? "animate-spin" : undefined} />
                        {isRefreshing ? "Syncing…" : "Refresh tools"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => openConnEdit(c)}><Pencil size={12} /> Edit</Button>
                    </div>
                  )}
                </div>
                {tools.length > 0 && (
                  <details className="lbl pl-0.5">
                    <summary className="cursor-pointer select-none">Discovered tools ({tools.length})</summary>
                    <div className="mt-1.5 flex flex-col gap-[3px] pl-2.5">
                      {tools.map((t) => (
                        <div key={t.name} className="flex flex-wrap items-baseline gap-2">
                          <code>{`${c.server_id}.${t.name}`}</code>
                          {t.description && <span>{t.description}</span>}
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </AdminSubRow>
            );
          })}
        </div>
      </section>

      <Modal
        open={Boolean(connModal)} onOpenChange={(v) => !v && setConnModal(null)}
        title={connModal?.editing ? `Edit Connector · ${connModal.editing.server_id}` : "Register MCP Connector"}
        ariaLabel="MCP Connector editor" formId="conn-editor-form" onSubmit={(e) => void saveConnector(e)}
        footerClassName="justify-between"
        footer={
          <>
            <div>
              {connModal?.editing && !KNOWN_SERVERS.includes(connModal.editing.server_id) && (
                <Button type="button" variant="outline" disabled={Boolean(deletingId) || connSaving} onClick={() => void deleteConnector(connModal.editing!.server_id)}>
                  <Trash2 size={12} /> {deletingId === connModal.editing.server_id ? "Deleting…" : "Delete connector"}
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setConnModal(null)}>Cancel</Button>
              <Button type="submit" variant="accent" disabled={connSaving}>{connSaving ? "Saving…" : "Save connector"}</Button>
            </div>
          </>
        }
      >
        <div className="form-row-2">
          <AdminField label="Server ID *"><input required maxLength={24} disabled={Boolean(connModal?.editing)} value={connForm.server_id} onChange={(e) => setConnForm((f) => ({ ...f, server_id: e.target.value }))} placeholder="bloomberg_mcp" /></AdminField>
          <AdminField label="Display name"><input value={connForm.display_name} onChange={(e) => setConnForm((f) => ({ ...f, display_name: e.target.value }))} placeholder="Bloomberg Terminal Feed" /></AdminField>
        </div>
        <AdminField label="Endpoint URL * (Streamable HTTP MCP)"><input required value={connForm.url} onChange={(e) => setConnForm((f) => ({ ...f, url: e.target.value }))} placeholder="https://mcp.internal.example/mcp" /></AdminField>
        <AdminField label="Description (shown to agents in the tool directory)"><input value={connForm.description} onChange={(e) => setConnForm((f) => ({ ...f, description: e.target.value }))} placeholder="e.g. NetSuite ERP vendor invoices, POs, and GL balances" /></AdminField>
        <AdminField label="Agent instructions (optional usage guidance)">
          <textarea rows={2} className="w-full resize-y text-[12.5px]" value={connForm.instructions} onChange={(e) => setConnForm((f) => ({ ...f, instructions: e.target.value }))} placeholder="e.g. Always check purchase order match before posting a vendor bill." />
        </AdminField>
        <div className="form-row-2">
          <AdminField label="Access mode">
            <select value={connForm.access_mode} onChange={(e) => setConnForm((f) => ({ ...f, access_mode: e.target.value as ConnectorForm["access_mode"] }))}>
              <option value="read_only">Read-only</option>
              <option value="read_write">Read / Write (approval-gated by default)</option>
            </select>
          </AdminField>
          <AdminField label="Authentication">
            <select value={connForm.auth_type} onChange={(e) => setConnForm((f) => ({ ...f, auth_type: e.target.value as ConnectorForm["auth_type"] }))}>
              <option value="bearer_secret">Bearer token (shared encrypted secret)</option>
              <option value="user_oauth">Per-user OAuth / Personal token</option>
              <option value="broker_jwt">Conclave Broker JWT (internal servers)</option>
              <option value="none">No outbound auth header</option>
            </select>
          </AdminField>
        </div>
        {connForm.auth_type === "user_oauth" && (
          <AdminToggle boxed checked={connForm.allow_shared_room_reads} onChange={(allow_shared_room_reads) => setConnForm((f) => ({ ...f, allow_shared_room_reads }))} label="Allow reads inside shared rooms" description="Keep unchecked (recommended) so users' personal OAuth accounts (e.g. Outlook Calendar/Mail) are only readable inside their Personal space and never spill into shared rooms. Shared-room OAuth requires Read-only mode and an explicit read-only tool allowlist." />
        )}
        {!KNOWN_SERVERS.includes(connForm.server_id.trim().toLowerCase()) && (connForm.access_mode === "read_only" || (connForm.auth_type === "user_oauth" && connForm.allow_shared_room_reads)) && (
          <AdminField
            label={
              connForm.auth_type === "user_oauth" && connForm.allow_shared_room_reads
                ? "Read-only tool allowlist * (comma-separated, required for shared rooms)"
                : "Read-only tool allowlist (optional, comma-separated; leave blank to allow all tools)"
            }
          >
            <input value={connForm.read_only_tools} onChange={(e) => setConnForm((f) => ({ ...f, read_only_tools: e.target.value }))} placeholder="search, get, list_items" />
          </AdminField>
        )}
        {connForm.auth_type !== "user_oauth" && !KNOWN_SERVERS.includes(connForm.server_id.trim().toLowerCase()) && (
          <div className="flex flex-col gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2">
            <div className="lbl font-semibold">Data classification (required — choose either restricted groups OR public data)</div>
            <AdminToggle checked={connForm.is_public_data} onChange={(is_public_data) => setConnForm((f) => ({ ...f, is_public_data, ...(is_public_data ? { label_groups: "" } : {}) }))} label="Firmwide / public data (no restricted access groups)" />
            {!connForm.is_public_data && (
              <AdminField label="Required access groups (comma-separated group IDs)">
                <input value={connForm.label_groups} onChange={(e) => setConnForm((f) => ({ ...f, label_groups: e.target.value }))} placeholder="deal_titan, ib_mna" />
              </AdminField>
            )}
          </div>
        )}
        {connForm.access_mode === "read_write" && (
          <div className="lbl -mt-1">Non-replay-safe calls on Read / Write connectors require human approval unless an explicit policy overrides them, and respect the platform action freeze.</div>
        )}
        {connForm.auth_type === "bearer_secret" && (
          <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="lbl font-semibold">Bearer secret (AES-256-GCM write-only)</span>
              {connModal?.editing?.has_secret && <Badge variant="success">Configured · {connModal.editing.secret_hint || "stored"}</Badge>}
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="password" autoComplete="new-password" aria-label="Connector bearer secret"
                className="h-[34px] flex-1 rounded-lg border border-[var(--input)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--text)]"
                value={connSecretInput} onChange={(e) => setConnSecretInput(e.target.value)}
                placeholder={connModal?.editing?.has_secret ? "Enter a new token to rotate secret…" : "Paste API / MCP bearer token…"}
              />
              {connModal?.editing?.has_secret && (
                <Button type="button" size="sm" variant="outline" disabled={connSecretBusy} onClick={() => void clearConnectorSecret(connModal.editing!.server_id)}>Clear secret</Button>
              )}
            </div>
          </div>
        )}
        <div className="form-row-2">
          <AdminField label="Rollout scope">
            <select value={connForm.rollout_scope} onChange={(e) => setConnForm((f) => ({ ...f, rollout_scope: e.target.value as ConnectorForm["rollout_scope"] }))}>
              <option value="global">Global</option>
              <option value="divisions">Specific divisions</option>
              <option value="spaces">Specific spaces</option>
            </select>
          </AdminField>
          <AdminField label="Timeout (seconds)">
            <input type="number" min={5} max={300} value={connForm.timeout_seconds} onChange={(e) => setConnForm((f) => ({ ...f, timeout_seconds: Number(e.target.value) || 30 }))} />
          </AdminField>
        </div>
        {connForm.rollout_scope === "divisions" && (
          <div className="flex flex-wrap gap-1.5">
            {divisions.map((d) => <AdminToggleChip key={d.division_id} selected={connForm.allowed_divisions.includes(d.division_id)} onClick={() => toggleScope("allowed_divisions", d.division_id)}>{d.display_name}</AdminToggleChip>)}
          </div>
        )}
        {connForm.rollout_scope === "spaces" && (
          <div className="flex flex-wrap gap-1.5">
            {spaces.map((s) => <AdminToggleChip key={s.space_id} selected={connForm.allowed_spaces.includes(s.space_id)} onClick={() => toggleScope("allowed_spaces", s.space_id)}>{s.name}</AdminToggleChip>)}
          </div>
        )}
        <AdminField label="Replay-safe read tools (comma-separated)"><input value={connForm.replay_safe_tools} onChange={(e) => setConnForm((f) => ({ ...f, replay_safe_tools: e.target.value }))} placeholder="search, get" /></AdminField>
        <AdminToggle checked={connForm.enabled} onChange={(enabled) => setConnForm((f) => ({ ...f, enabled }))} label="Connector enabled" />
      </Modal>
    </div>
  );
}
