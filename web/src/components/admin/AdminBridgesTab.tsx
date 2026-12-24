import {
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Link2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import {
  api,
  type ChannelBinding,
  type ChannelDelivery,
  type Space,
} from "@/lib/api";
import { cn, dateTime } from "@/lib/utils";
import { AdminChannelsSection } from "../notifications/AdminChannelsSection";
import { Badge, Button } from "../ui/primitives";

type AdminBridgesTabProps = {
  bindings: ChannelBinding[];
  spaces: Space[];
  canViewPlatform?: boolean;
  onChanged: () => void;
};

export function AdminBridgesTab({
  bindings,
  spaces,
  canViewPlatform = false,
  onChanged,
}: AdminBridgesTabProps) {
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [providerFilter, setProviderFilter] = useState<"all" | "teams" | "slack">("all");
  const [search, setSearch] = useState("");
  const [oneTimeSecret, setOneTimeSecret] = useState<{
    bindingId: string;
    secret: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Deliveries inspector
  const [deliveries, setDeliveries] = useState<Record<string, ChannelDelivery[]>>({});

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ChannelBinding | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    space_id: "",
    provider: "teams" as "teams" | "slack",
    external_channel_id: "",
    external_channel_name: "",
    webhook_url: "",
    user_map_json: "{}",
    post_agent_answers: true,
    post_approvals: true,
  });

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    for (const b of bindings) {
      if (b.enabled) active++;
      else paused++;
    }
    return { active, paused, all: bindings.length };
  }, [bindings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bindings.filter((b) => {
      if (statusFilter === "active" && !b.enabled) return false;
      if (statusFilter === "paused" && b.enabled) return false;
      if (providerFilter !== "all" && b.provider !== providerFilter) return false;
      if (!q) return true;
      return (
        (b.external_channel_name || "").toLowerCase().includes(q) ||
        b.external_channel_id.toLowerCase().includes(q) ||
        (b.space_name || b.space_id).toLowerCase().includes(q)
      );
    });
  }, [bindings, statusFilter, providerFilter, search]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      space_id: spaces[0]?.space_id ?? "",
      provider: "teams",
      external_channel_id: "",
      external_channel_name: "",
      webhook_url: "",
      user_map_json: "{}",
      post_agent_answers: true,
      post_approvals: true,
    });
    setModalOpen(true);
  };

  const openEdit = (b: ChannelBinding) => {
    setEditing(b);
    setForm({
      space_id: b.space_id,
      provider: b.provider,
      external_channel_id: b.external_channel_id,
      external_channel_name: b.external_channel_name || "",
      webhook_url: b.webhook_url || "",
      user_map_json: JSON.stringify(b.allowed_external_users ?? {}, null, 2),
      post_agent_answers: b.post_agent_answers,
      post_approvals: b.post_approvals,
    });
    setModalOpen(true);
  };

  const saveBinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    let userMap: Record<string, string> = {};
    try {
      userMap = form.user_map_json.trim() ? JSON.parse(form.user_map_json) : {};
    } catch {
      toast.error("External user map must be valid JSON");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.patchChannelBinding(editing.binding_id, {
          external_channel_name: form.external_channel_name.trim(),
          webhook_url: form.webhook_url.trim(),
          allowed_external_users: userMap,
          post_agent_answers: form.post_agent_answers,
          post_approvals: form.post_approvals,
        });
        toast.success("Updated channel bridge");
      } else {
        const created = await api.createChannelBinding({
          space_id: form.space_id,
          provider: form.provider,
          external_channel_id: form.external_channel_id.trim(),
          external_channel_name: form.external_channel_name.trim(),
          webhook_url: form.webhook_url.trim(),
          allowed_external_users: userMap,
          post_agent_answers: form.post_agent_answers,
          post_approvals: form.post_approvals,
        });
        if (created.signing_secret) {
          setOneTimeSecret({
            bindingId: created.binding_id,
            secret: created.signing_secret,
          });
        }
        toast.success("Created channel bridge");
      }
      setModalOpen(false);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not save channel bridge");
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (b: ChannelBinding) => {
    setBusyId(b.binding_id);
    try {
      await api.patchChannelBinding(b.binding_id, { enabled: !b.enabled });
      toast.success(b.enabled ? "Bridge paused" : "Bridge enabled");
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update bridge");
    } finally {
      setBusyId(null);
    }
  };

  const rotateSecret = async (b: ChannelBinding) => {
    setBusyId(b.binding_id);
    try {
      const res = await api.rotateChannelSecret(b.binding_id);
      setOneTimeSecret({ bindingId: b.binding_id, secret: res.signing_secret });
      toast.success("Rotated HMAC signing secret");
    } catch (err) {
      toast.error((err as Error).message || "Could not rotate secret");
    } finally {
      setBusyId(null);
    }
  };

  const deleteBinding = async (b: ChannelBinding) => {
    setBusyId(b.binding_id);
    try {
      await api.deleteChannelBinding(b.binding_id);
      setConfirmDeleteId(null);
      toast.success("Deleted channel bridge");
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete bridge");
    } finally {
      setBusyId(null);
    }
  };

  const toggleDeliveries = async (b: ChannelBinding) => {
    if (deliveries[b.binding_id]) {
      setDeliveries((prev) => {
        const next = { ...prev };
        delete next[b.binding_id];
        return next;
      });
      return;
    }
    try {
      const list = await api.channelDeliveries(b.binding_id);
      setDeliveries((prev) => ({ ...prev, [b.binding_id]: list }));
    } catch (err) {
      toast.error((err as Error).message || "Could not load deliveries");
    }
  };

  return (
    <div
      data-testid="conclave-admin-bridges-tab"
      style={{ display: "flex", flexDirection: "column", gap: 12 }}
    >
      {canViewPlatform && <AdminChannelsSection />}

      {/* One-time HMAC secret banner (persists across tab switches) */}
      {oneTimeSecret && (
        <div className="admin-notice-bar">
          <div style={{ minWidth: 0 }}>
            <strong>One-time HMAC signing secret ({oneTimeSecret.bindingId}):</strong>{" "}
            <code style={{ userSelect: "all" }}>{oneTimeSecret.secret}</code>
            <div className="lbl">Copy this secret now — it will not be displayed again.</div>
          </div>
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(oneTimeSecret.secret);
                toast.success("Secret copied");
              }}
            >
              <Copy size={12} /> Copy
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setOneTimeSecret(null)}
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      <div className="admin-toolbar">
        <div className="admin-seg">
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "active" && "is-active")}
            onClick={() => setStatusFilter("active")}
          >
            Active <span className="admin-tab-count">{counts.active}</span>
          </button>
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "paused" && "is-active")}
            onClick={() => setStatusFilter("paused")}
          >
            Paused <span className="admin-tab-count">{counts.paused}</span>
          </button>
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "all" && "is-active")}
            onClick={() => setStatusFilter("all")}
          >
            All <span className="admin-tab-count">{counts.all}</span>
          </button>
        </div>

        <div className="admin-search-wrap">
          <Search
            size={13}
            className="nav-search-icon"
            style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", color: "var(--muted-text)" }}
          />
          <input
            className="admin-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search channels or spaces…"
            aria-label="Search channel bridges"
          />
        </div>

        <select
          className="admin-select-compact"
          aria-label="Filter provider"
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value as any)}
        >
          <option value="all">Teams &amp; Slack</option>
          <option value="teams">Microsoft Teams</option>
          <option value="slack">Slack</option>
        </select>

        <div className="admin-toolbar-actions">
          <Button size="sm" variant="accent" onClick={openCreate}>
            <Plus size={13} /> New bridge
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="admin-empty">
          <Link2 size={22} />
          <strong>No channel bridges found</strong>
          <span className="lbl">
            Connect a Microsoft Teams or Slack channel to a governed Conclave space.
          </span>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filtered.map((b) => {
            const deliv = deliveries[b.binding_id];
            const isBusy = busyId === b.binding_id;
            const mappedCount =
              b.mapped_user_count ?? Object.keys(b.allowed_external_users ?? {}).length;
            const confirmedCount = b.confirmed_users?.length ?? 0;

            return (
              <article
                key={b.binding_id}
                className={cn("policy-card", !b.enabled && "is-paused")}
              >
                <div className="policy-card-head">
                  <div>
                    <div className="policy-title-row">
                      <span className="policy-title">
                        {b.external_channel_name || b.external_channel_id}
                      </span>
                      <Badge variant={b.enabled ? "success" : "secondary"}>
                        {b.enabled ? "Active" : "Paused"}
                      </Badge>
                      <Badge variant="outline">{b.provider}</Badge>
                      <Badge variant="secondary">{b.space_name || b.space_id}</Badge>
                    </div>
                    <div className="lbl" style={{ marginTop: 4 }}>
                      Channel ID: <code>{b.external_channel_id}</code> · {mappedCount} mapped
                      user(s) ({confirmedCount} confirmed)
                    </div>
                  </div>

                  <div className="policy-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void toggleDeliveries(b)}
                    >
                      {deliv ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      Deliveries
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => void toggleEnabled(b)}
                    >
                      {b.enabled ? <Pause size={12} /> : <Play size={12} />}
                      {b.enabled ? "Pause" : "Enable"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(b)}>
                      <Pencil size={12} /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      title="Rotate HMAC signing secret"
                      onClick={() => void rotateSecret(b)}
                    >
                      <KeyRound size={12} /> Rotate
                    </Button>
                    {confirmDeleteId === b.binding_id ? (
                      <>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isBusy}
                          onClick={() => void deleteBinding(b)}
                        >
                          Confirm delete
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Delete bridge"
                        onClick={() => setConfirmDeleteId(b.binding_id)}
                      >
                        <Trash2 size={12} />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="policy-meta-grid">
                  <div className="policy-kv">
                    <span className="policy-k">Outbound</span>
                    <span>
                      {b.post_agent_answers ? "Agent answers" : "No answers"} ·{" "}
                      {b.post_approvals ? "Approval cards" : "No approval cards"}
                    </span>
                  </div>
                  {b.webhook_url && (
                    <div className="policy-kv">
                      <span className="policy-k">Webhook</span>
                      <code className="lbl">{b.webhook_url}</code>
                    </div>
                  )}
                </div>

                {deliv && (
                  <div className="admin-sublist">
                    {deliv.length === 0 ? (
                      <div className="lbl">No outbound deliveries logged yet.</div>
                    ) : (
                      deliv.slice(0, 8).map((d) => (
                        <div key={d.delivery_id} className="admin-subrow">
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <Badge variant={d.error ? "destructive" : "success"}>
                              {d.status}
                            </Badge>
                            <Badge variant="outline">{d.kind}</Badge>
                            <span className="lbl">{dateTime(d.created_at)}</span>
                          </div>
                          {d.error && (
                            <span className="lbl" style={{ color: "var(--alert-ink)" }}>
                              {d.error}
                            </span>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Channel bridge editor"
          onClick={() => setModalOpen(false)}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>{editing ? "Edit Channel Bridge" : "New Channel Bridge"}</h2>
              <Button size="icon" variant="ghost" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <form
              id="bridge-editor-form"
              className="admin-modal-body"
              onSubmit={(e) => void saveBinding(e)}
            >
              {!editing && (
                <div className="form-row-2">
                  <label className="form-field">
                    <span className="lbl">Conclave space *</span>
                    <select
                      required
                      value={form.space_id}
                      onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}
                    >
                      {spaces.map((s) => (
                        <option key={s.space_id} value={s.space_id}>
                          {s.name} ({s.kind})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span className="lbl">Provider</span>
                    <select
                      value={form.provider}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, provider: e.target.value as any }))
                      }
                    >
                      <option value="teams">Microsoft Teams</option>
                      <option value="slack">Slack</option>
                    </select>
                  </label>
                </div>
              )}

              <div className="form-row-2">
                {!editing && (
                  <label className="form-field">
                    <span className="lbl">External channel ID *</span>
                    <input
                      required
                      value={form.external_channel_id}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, external_channel_id: e.target.value }))
                      }
                      placeholder="19:abc... or C012345"
                    />
                  </label>
                )}
                <label className="form-field">
                  <span className="lbl">External channel name</span>
                  <input
                    value={form.external_channel_name}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, external_channel_name: e.target.value }))
                    }
                    placeholder="#credit-desk"
                  />
                </label>
              </div>

              <label className="form-field">
                <span className="lbl">Outbound webhook URL (HTTPS)</span>
                <input
                  value={form.webhook_url}
                  onChange={(e) => setForm((f) => ({ ...f, webhook_url: e.target.value }))}
                  placeholder="https://hooks.slack.com/services/..."
                />
              </label>

              <label className="form-field">
                <span className="lbl">
                  Allowed external users map JSON (<code>{"{\"external_id\": \"principal_id\"}"}</code>)
                </span>
                <textarea
                  rows={3}
                  value={form.user_map_json}
                  onChange={(e) => setForm((f) => ({ ...f, user_map_json: e.target.value }))}
                  style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}
                />
              </label>

              <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={form.post_agent_answers}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, post_agent_answers: e.target.checked }))
                    }
                  />
                  Post agent answers
                </label>
                <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={form.post_approvals}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, post_approvals: e.target.checked }))
                    }
                  />
                  Post interactive approval cards
                </label>
              </div>
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="bridge-editor-form"
                variant="accent"
                disabled={saving}
              >
                {saving ? "Saving…" : editing ? "Save bridge" : "Create bridge"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
