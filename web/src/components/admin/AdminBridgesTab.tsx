import { ChevronDown, ChevronRight, Copy, KeyRound, Link2, Pause, Pencil, Play, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type ChannelBinding, type ChannelDelivery, type Space } from "@/lib/api";
import { dateTime } from "@/lib/utils";
import { AdminChannelsSection } from "../notifications/AdminChannelsSection";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import {
  AdminAlertBanner, AdminCard, AdminCardHeader, AdminEmptyState, AdminField, AdminFilterBar,
  AdminMetaGrid, AdminMetaItem, AdminSubRow, AdminToggle, ConfirmDeleteAction,
} from "./AdminPrimitives";

type AdminBridgesTabProps = {
  bindings: ChannelBinding[];
  spaces: Space[];
  canViewPlatform?: boolean;
  onChanged: () => void;
};

const EMPTY_FORM = {
  space_id: "", provider: "teams" as "teams" | "slack", external_channel_id: "", external_channel_name: "",
  webhook_url: "", user_map_json: "{}", post_agent_answers: true, post_approvals: true,
};

export function AdminBridgesTab({ bindings, spaces, canViewPlatform = false, onChanged }: AdminBridgesTabProps) {
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [providerFilter, setProviderFilter] = useState<"all" | "teams" | "slack">("all");
  const [search, setSearch] = useState("");
  const [oneTimeSecret, setOneTimeSecret] = useState<{ bindingId: string; secret: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, ChannelDelivery[]>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ChannelBinding | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const counts = useMemo(() => {
    let active = 0, paused = 0;
    for (const b of bindings) b.enabled ? active++ : paused++;
    return { active, paused, all: bindings.length };
  }, [bindings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bindings.filter((b) =>
      !(statusFilter === "active" && !b.enabled) &&
      !(statusFilter === "paused" && b.enabled) &&
      (providerFilter === "all" || b.provider === providerFilter) &&
      (!q || [b.external_channel_name || "", b.external_channel_id, b.space_name || b.space_id].some((s) => s.toLowerCase().includes(q))),
    );
  }, [bindings, statusFilter, providerFilter, search]);

  const openEditor = (b?: ChannelBinding) => {
    setEditing(b ?? null);
    setForm(b ? {
      space_id: b.space_id, provider: b.provider, external_channel_id: b.external_channel_id,
      external_channel_name: b.external_channel_name || "", webhook_url: b.webhook_url || "",
      user_map_json: JSON.stringify(b.allowed_external_users ?? {}, null, 2),
      post_agent_answers: b.post_agent_answers, post_approvals: b.post_approvals,
    } : { ...EMPTY_FORM, space_id: spaces[0]?.space_id ?? "" });
    setModalOpen(true);
  };

  const saveBinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    let userMap: Record<string, string> = {};
    try { userMap = form.user_map_json.trim() ? JSON.parse(form.user_map_json) : {}; }
    catch { return void toast.error("External user map must be valid JSON"); }
    setSaving(true);
    try {
      const common = {
        external_channel_name: form.external_channel_name.trim(), webhook_url: form.webhook_url.trim(),
        allowed_external_users: userMap, post_agent_answers: form.post_agent_answers, post_approvals: form.post_approvals,
      };
      if (editing) {
        await api.patchChannelBinding(editing.binding_id, common);
        toast.success("Updated channel bridge");
      } else {
        const created = await api.createChannelBinding({ ...common, space_id: form.space_id, provider: form.provider, external_channel_id: form.external_channel_id.trim() });
        if (created.signing_secret) setOneTimeSecret({ bindingId: created.binding_id, secret: created.signing_secret });
        toast.success("Created channel bridge");
      }
      setModalOpen(false);
      onChanged();
    } catch (err) { toast.error((err as Error).message || "Could not save channel bridge"); }
    finally { setSaving(false); }
  };

  const runAction = async (id: string, fn: () => Promise<void>, fallbackErr: string) => {
    setBusyId(id);
    try { await fn(); }
    catch (err) { toast.error((err as Error).message || fallbackErr); }
    finally { setBusyId(null); }
  };

  const toggleDeliveries = async (b: ChannelBinding) => {
    if (deliveries[b.binding_id]) return setDeliveries(({ [b.binding_id]: _, ...rest }) => rest);
    try { const list = await api.channelDeliveries(b.binding_id); setDeliveries((prev) => ({ ...prev, [b.binding_id]: list })); }
    catch (err) { toast.error((err as Error).message || "Could not load deliveries"); }
  };

  return (
    <div data-testid="conclave-admin-bridges-tab" className="flex flex-col gap-3">
      {canViewPlatform && <AdminChannelsSection />}

      {oneTimeSecret && (
        <AdminAlertBanner
          tone="success"
          onDismiss={() => setOneTimeSecret(null)}
          action={
            <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(oneTimeSecret.secret); toast.success("Secret copied"); }}>
              <Copy size={12} /> Copy
            </Button>
          }
        >
          <strong>One-time HMAC signing secret ({oneTimeSecret.bindingId}):</strong>{" "}
          <code className="select-all">{oneTimeSecret.secret}</code>
          <div className="lbl">Copy this secret now — it will not be displayed again.</div>
        </AdminAlertBanner>
      )}

      <AdminFilterBar
        status={statusFilter}
        onStatusChange={setStatusFilter}
        statusTabs={[
          { id: "active", label: "Active", count: counts.active },
          { id: "paused", label: "Paused", count: counts.paused },
          { id: "all", label: "All", count: counts.all },
        ]}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search channels or spaces…"
        searchAriaLabel="Search channel bridges"
        filters={
          <select className="admin-select-compact" aria-label="Filter provider" value={providerFilter} onChange={(e) => setProviderFilter(e.target.value as typeof providerFilter)}>
            <option value="all">Teams &amp; Slack</option>
            <option value="teams">Microsoft Teams</option>
            <option value="slack">Slack</option>
          </select>
        }
        actions={<Button size="sm" variant="accent" onClick={() => openEditor()}><Plus size={13} /> New bridge</Button>}
      />

      {filtered.length === 0 ? (
        <AdminEmptyState icon={<Link2 size={22} />} title="No channel bridges found" description="Connect a Microsoft Teams or Slack channel to a governed Conclave space." />
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((b) => {
            const deliv = deliveries[b.binding_id];
            const isBusy = busyId === b.binding_id;
            const mappedCount = b.mapped_user_count ?? Object.keys(b.allowed_external_users ?? {}).length;
            const confirmedCount = b.confirmed_users?.length ?? 0;
            return (
              <AdminCard key={b.binding_id} paused={!b.enabled}>
                <AdminCardHeader
                  title={b.external_channel_name || b.external_channel_id}
                  badges={
                    <>
                      <Badge variant={b.enabled ? "success" : "secondary"}>{b.enabled ? "Active" : "Paused"}</Badge>
                      <Badge variant="outline">{b.provider}</Badge>
                      <Badge variant="secondary">{b.space_name || b.space_id}</Badge>
                    </>
                  }
                  subtitle={<>Channel ID: <code>{b.external_channel_id}</code> · {mappedCount} mapped user(s) ({confirmedCount} confirmed)</>}
                  actions={
                    <>
                      <Button size="sm" variant="ghost" onClick={() => void toggleDeliveries(b)}>
                        {deliv ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Deliveries
                      </Button>
                      <Button size="sm" variant="outline" disabled={isBusy} onClick={() => void runAction(b.binding_id, async () => { await api.patchChannelBinding(b.binding_id, { enabled: !b.enabled }); toast.success(b.enabled ? "Bridge paused" : "Bridge enabled"); onChanged(); }, "Could not update bridge")}>
                        {b.enabled ? <Pause size={12} /> : <Play size={12} />} {b.enabled ? "Pause" : "Enable"}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => openEditor(b)}><Pencil size={12} /> Edit</Button>
                      <Button size="sm" variant="ghost" disabled={isBusy} title="Rotate HMAC signing secret" onClick={() => void runAction(b.binding_id, async () => { const res = await api.rotateChannelSecret(b.binding_id); setOneTimeSecret({ bindingId: b.binding_id, secret: res.signing_secret }); toast.success("Rotated HMAC signing secret"); }, "Could not rotate secret")}>
                        <KeyRound size={12} /> Rotate
                      </Button>
                      <ConfirmDeleteAction
                        busy={isBusy}
                        ariaLabel="Delete bridge"
                        onConfirm={() => runAction(b.binding_id, async () => { await api.deleteChannelBinding(b.binding_id); toast.success("Deleted channel bridge"); onChanged(); }, "Could not delete bridge")}
                      />
                    </>
                  }
                />
                <AdminMetaGrid>
                  <AdminMetaItem label="Outbound">
                    <span>{b.post_agent_answers ? "Agent answers" : "No answers"} · {b.post_approvals ? "Approval cards" : "No approval cards"}</span>
                  </AdminMetaItem>
                  {b.webhook_url && <AdminMetaItem label="Webhook"><code className="lbl">{b.webhook_url}</code></AdminMetaItem>}
                </AdminMetaGrid>
                {deliv && (
                  <div className="flex flex-col gap-[7px] border-t border-[var(--line)] pt-2.5">
                    {deliv.length === 0 ? <div className="lbl">No outbound deliveries logged yet.</div> : deliv.slice(0, 8).map((d) => (
                      <AdminSubRow key={d.delivery_id}>
                        <div className="flex items-center gap-2">
                          <Badge variant={d.error ? "destructive" : "success"}>{d.status}</Badge>
                          <Badge variant="outline">{d.kind}</Badge>
                          <span className="lbl">{dateTime(d.created_at)}</span>
                        </div>
                        {d.error && <span className="lbl text-[var(--alert-ink)]">{d.error}</span>}
                      </AdminSubRow>
                    ))}
                  </div>
                )}
              </AdminCard>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen} onOpenChange={setModalOpen}
        title={editing ? "Edit Channel Bridge" : "New Channel Bridge"} ariaLabel="Channel bridge editor"
        formId="bridge-editor-form" onSubmit={(e) => void saveBinding(e)}
        footer={<><Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button><Button type="submit" variant="accent" disabled={saving}>{saving ? "Saving…" : editing ? "Save bridge" : "Create bridge"}</Button></>}
      >
        {!editing && (
          <div className="form-row-2">
            <AdminField label="Conclave space *">
              <select required value={form.space_id} onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}>
                {spaces.map((s) => <option key={s.space_id} value={s.space_id}>{s.name} ({s.kind})</option>)}
              </select>
            </AdminField>
            <AdminField label="Provider">
              <select value={form.provider} onChange={(e) => setForm((f) => ({ ...f, provider: e.target.value as "teams" | "slack" }))}>
                <option value="teams">Microsoft Teams</option>
                <option value="slack">Slack</option>
              </select>
            </AdminField>
          </div>
        )}
        <div className="form-row-2">
          {!editing && (
            <AdminField label="External channel ID *">
              <input required value={form.external_channel_id} onChange={(e) => setForm((f) => ({ ...f, external_channel_id: e.target.value }))} placeholder="19:abc... or C012345" />
            </AdminField>
          )}
          <AdminField label="External channel name">
            <input value={form.external_channel_name} onChange={(e) => setForm((f) => ({ ...f, external_channel_name: e.target.value }))} placeholder="#credit-desk" />
          </AdminField>
        </div>
        <AdminField label="Outbound webhook URL (HTTPS)">
          <input value={form.webhook_url} onChange={(e) => setForm((f) => ({ ...f, webhook_url: e.target.value }))} placeholder="https://hooks.slack.com/services/..." />
        </AdminField>
        <AdminField label={<>Allowed external users map JSON (<code>{'{"external_id": "principal_id"}'}</code>)</>}>
          <textarea rows={3} className="font-mono text-[12px]" value={form.user_map_json} onChange={(e) => setForm((f) => ({ ...f, user_map_json: e.target.value }))} />
        </AdminField>
        <div className="flex flex-wrap gap-4">
          <AdminToggle checked={form.post_agent_answers} onChange={(post_agent_answers) => setForm((f) => ({ ...f, post_agent_answers }))} label="Post agent answers" />
          <AdminToggle checked={form.post_approvals} onChange={(post_approvals) => setForm((f) => ({ ...f, post_approvals }))} label="Post interactive approval cards" />
        </div>
      </Modal>
    </div>
  );
}
