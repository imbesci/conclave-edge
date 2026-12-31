import { ChevronDown, ChevronRight, Copy, KeyRound, Link2, Pause, Pencil, Play, Plus, X } from "lucide-react";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type ChannelBinding, type ChannelDelivery, type Space } from "@/lib/api";
import { dateTime } from "@/lib/utils";
import { AdminChannelsSection } from "../notifications/AdminChannelsSection";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import { PersonPick, PickField } from "./AdminPickers";
import {
  AdminAlertBanner,
  AdminCard,
  AdminCardHeader,
  AdminEmptyState,
  AdminField,
  AdminFilterBar,
  AdminMetaGrid,
  AdminMetaItem,
  AdminSubRow,
  AdminToggle,
  ConfirmDeleteAction,
} from "./AdminPrimitives";

type AdminBridgesTabProps = {
  bindings: ChannelBinding[];
  spaces: Space[];
  canViewPlatform?: boolean;
  onChanged: () => void;
};

let nextKey = 1;

export function channelIdFrom(text: string): string {
  const part = /\/channel\/([^/?#]+)/.exec(text)?.[1] ?? text;
  try {
    return /%/.test(part) ? decodeURIComponent(part) : part;
  } catch {
    return part;
  }
}

const EMPTY_FORM = {
  space_id: "",
  external_channel_id: "",
  external_channel_name: "",
  webhook_url: "",
  users: [] as { key: number; account: string; person: string }[],
  post_agent_answers: true,
  post_approvals: true,
};

type UseBridgeActionsOptions = {
  spaces: Space[];
  onChanged: () => void;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: ChannelBinding | null;
  setEditing: Dispatch<SetStateAction<ChannelBinding | null>>;
  form: {
    space_id: string;
    external_channel_id: string;
    external_channel_name: string;
    webhook_url: string;
    users: { key: number; account: string; person: string }[];
    post_agent_answers: boolean;
    post_approvals: boolean;
  };
  setForm: Dispatch<
    SetStateAction<{
      space_id: string;
      external_channel_id: string;
      external_channel_name: string;
      webhook_url: string;
      users: { key: number; account: string; person: string }[];
      post_agent_answers: boolean;
      post_approvals: boolean;
    }>
  >;
};

function useBridgeActions({
  spaces,
  onChanged,
  setModalOpen,
  editing,
  setEditing,
  form,
  setForm,
}: UseBridgeActionsOptions) {
  const openEditor = (b?: ChannelBinding) => {
    setEditing(b ?? null);
    setForm(
      b
        ? {
            space_id: b.space_id,
            external_channel_id: b.external_channel_id,
            external_channel_name: b.external_channel_name || "",
            webhook_url: b.webhook_url || "",
            users: Object.entries(b.allowed_external_users ?? {}).map(([account, person]) => ({
              key: nextKey++,
              account,
              person,
            })),
            post_agent_answers: b.post_agent_answers,
            post_approvals: b.post_approvals,
          }
        : { ...EMPTY_FORM, space_id: spaces.find((s) => s.kind !== "personal")?.space_id ?? "" },
    );
    setModalOpen(true);
  };
  const setUser = (i: number, patch: Partial<{ account: string; person: string }>) =>
    setForm((f) => ({ ...f, users: f.users.map((u, n) => (n === i ? { ...u, ...patch } : u)) }));
  const [oneTimeSecret, setOneTimeSecret] = useState<{ bindingId: string; secret: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const saveBinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const users = form.users
      .map((u) => ({ ...u, account: u.account.trim() }))
      .filter((u) => u.account || u.person);
    if (users.some((u) => !u.account || !u.person))
      return void toast.error("Give each person both a Teams user ID and a name, or remove the line.");
    if (new Set(users.map((u) => u.account)).size < users.length)
      return void toast.error("A Teams user ID is there twice.");
    setSaving(true);
    try {
      const common = {
        external_channel_name: form.external_channel_name.trim(),
        webhook_url: form.webhook_url.trim(),
        allowed_external_users: Object.fromEntries(users.map((u) => [u.account, u.person])),
        post_agent_answers: form.post_agent_answers,
        post_approvals: form.post_approvals,
      };
      if (editing) {
        await api.patchChannelBinding(editing.binding_id, common);
        toast.success("Saved");
      } else {
        const created = await api.createChannelBinding({
          ...common,
          space_id: form.space_id,
          provider: "teams",
          external_channel_id: form.external_channel_id.trim(),
        });
        if (created.signing_secret)
          setOneTimeSecret({ bindingId: created.binding_id, secret: created.signing_secret });
        toast.success("Connected the channel");
      }
      setModalOpen(false);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not save the channel");
    } finally {
      setSaving(false);
    }
  };
  const [busyId, setBusyId] = useState<string | null>(null);
  const runAction = async (id: string, fn: () => Promise<void>, fallbackErr: string) => {
    setBusyId(id);
    try {
      await fn();
    } catch (err) {
      toast.error((err as Error).message || fallbackErr);
    } finally {
      setBusyId(null);
    }
  };
  const [deliveries, setDeliveries] = useState<Record<string, ChannelDelivery[]>>({});
  const toggleDeliveries = async (b: ChannelBinding) => {
    if (deliveries[b.binding_id]) return setDeliveries(({ [b.binding_id]: _, ...rest }) => rest);
    try {
      const list = await api.channelDeliveries(b.binding_id);
      setDeliveries((prev) => ({ ...prev, [b.binding_id]: list }));
    } catch (err) {
      toast.error((err as Error).message || "Could not load deliveries");
    }
  };
  return {
    openEditor,
    setUser,
    oneTimeSecret,
    setOneTimeSecret,
    saving,
    saveBinding,
    busyId,
    runAction,
    deliveries,
    toggleDeliveries,
  };
}

type BridgeListProps = {
  onChanged: () => void;
  filtered: ChannelBinding[];
  openEditor: (b?: ChannelBinding) => void;
  setOneTimeSecret: Dispatch<SetStateAction<{ bindingId: string; secret: string } | null>>;
  busyId: string | null;
  runAction: (id: string, fn: () => Promise<void>, fallbackErr: string) => Promise<void>;
  deliveries: Record<string, ChannelDelivery[]>;
  toggleDeliveries: (b: ChannelBinding) => Promise<void>;
};

function BridgeList({
  onChanged,
  filtered,
  openEditor,
  setOneTimeSecret,
  busyId,
  runAction,
  deliveries,
  toggleDeliveries,
}: BridgeListProps) {
  return (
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
                  <Badge variant={b.enabled ? "success" : "secondary"}>
                    {b.enabled ? "Active" : "Paused"}
                  </Badge>
                  <Badge variant="secondary">{b.space_name || b.space_id}</Badge>
                </>
              }
              subtitle={
                <>
                  {mappedCount === 1 ? "1 person" : `${mappedCount} people`}, {confirmedCount} confirmed ·{" "}
                  <code>{b.external_channel_id}</code>
                </>
              }
              actions={
                <>
                  <Button size="sm" variant="ghost" onClick={() => void toggleDeliveries(b)}>
                    {deliv ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Deliveries
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() =>
                      void runAction(
                        b.binding_id,
                        async () => {
                          await api.patchChannelBinding(b.binding_id, { enabled: !b.enabled });
                          toast.success(b.enabled ? "Paused" : "Turned on");
                          onChanged();
                        },
                        "Could not change it",
                      )
                    }
                  >
                    {b.enabled ? <Pause size={12} /> : <Play size={12} />} {b.enabled ? "Pause" : "Enable"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => openEditor(b)}>
                    <Pencil size={12} /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isBusy}
                    title="Make a new signing secret"
                    onClick={() =>
                      void runAction(
                        b.binding_id,
                        async () => {
                          const res = await api.rotateChannelSecret(b.binding_id);
                          setOneTimeSecret({ bindingId: b.binding_id, secret: res.signing_secret });
                          toast.success("Made a new signing secret");
                        },
                        "Could not rotate secret",
                      )
                    }
                  >
                    <KeyRound size={12} /> New secret
                  </Button>
                  <ConfirmDeleteAction
                    busy={isBusy}
                    ariaLabel="Disconnect"
                    onConfirm={() =>
                      runAction(
                        b.binding_id,
                        async () => {
                          await api.deleteChannelBinding(b.binding_id);
                          toast.success("Disconnected the channel");
                          onChanged();
                        },
                        "Could not disconnect it",
                      )
                    }
                  />
                </>
              }
            />
            <AdminMetaGrid>
              <AdminMetaItem label="Posts">
                <span>
                  {[b.post_agent_answers && "Answers", b.post_approvals && "Approvals"]
                    .filter(Boolean)
                    .join(" and ") || "Nothing"}
                </span>
              </AdminMetaItem>
              {b.webhook_url && (
                <AdminMetaItem label="Webhook">
                  <code className="lbl">{b.webhook_url}</code>
                </AdminMetaItem>
              )}
            </AdminMetaGrid>
            {deliv && (
              <div className="flex flex-col gap-[7px] border-t border-[var(--line)] pt-2.5">
                {deliv.length === 0 ? (
                  <div className="lbl">No outbound deliveries logged yet.</div>
                ) : (
                  deliv.slice(0, 8).map((d) => (
                    <AdminSubRow key={d.delivery_id}>
                      <div className="flex items-center gap-2">
                        <Badge variant={d.error ? "destructive" : "success"}>{d.status}</Badge>
                        <Badge variant="outline">{d.kind}</Badge>
                        <span className="lbl">{dateTime(d.created_at)}</span>
                      </div>
                      {d.error && <span className="lbl text-[var(--alert-ink)]">{d.error}</span>}
                    </AdminSubRow>
                  ))
                )}
              </div>
            )}
          </AdminCard>
        );
      })}
    </div>
  );
}

type BridgeEditorModalProps = {
  spaces: Space[];
  modalOpen: boolean;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: ChannelBinding | null;
  form: {
    space_id: string;
    external_channel_id: string;
    external_channel_name: string;
    webhook_url: string;
    users: { key: number; account: string; person: string }[];
    post_agent_answers: boolean;
    post_approvals: boolean;
  };
  setForm: Dispatch<
    SetStateAction<{
      space_id: string;
      external_channel_id: string;
      external_channel_name: string;
      webhook_url: string;
      users: { key: number; account: string; person: string }[];
      post_agent_answers: boolean;
      post_approvals: boolean;
    }>
  >;
  setUser: (i: number, patch: Partial<{ account: string; person: string }>) => void;
  saving: boolean;
  saveBinding: (e: React.FormEvent) => Promise<undefined>;
};

function BridgeEditorModal({
  spaces,
  modalOpen,
  setModalOpen,
  editing,
  form,
  setForm,
  setUser,
  saving,
  saveBinding,
}: BridgeEditorModalProps) {
  return (
    <Modal
      open={modalOpen}
      onOpenChange={setModalOpen}
      title={editing ? "Edit the channel" : "Connect a Teams channel"}
      ariaLabel="Channel bridge editor"
      formId="bridge-editor-form"
      onSubmit={(e) => void saveBinding(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : editing ? "Save" : "Connect"}
          </Button>
        </>
      }
    >
      {!editing && (
        <AdminField label="Room">
          <select
            required
            value={form.space_id}
            onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}
          >
            {spaces
              .filter((s) => s.kind !== "personal")
              .map((s) => (
                <option key={s.space_id} value={s.space_id}>
                  {s.name}
                </option>
              ))}
          </select>
        </AdminField>
      )}
      <div className="form-row-2">
        <AdminField label="Channel name">
          <input
            value={form.external_channel_name}
            onChange={(e) => setForm((f) => ({ ...f, external_channel_name: e.target.value }))}
            placeholder="Credit desk"
          />
        </AdminField>
        {!editing && (
          <AdminField label="Channel" hint="In Teams, choose “Get link to channel” and paste the link here.">
            <input
              required
              value={form.external_channel_id}
              onChange={(e) => setForm((f) => ({ ...f, external_channel_id: channelIdFrom(e.target.value) }))}
              placeholder="The link, or 19:abc…@thread.tacv2"
            />
          </AdminField>
        )}
      </div>
      <AdminField
        label="Webhook address (optional)"
        hint="Leave it empty when the Conclave app is installed in Teams."
      >
        <input
          value={form.webhook_url}
          onChange={(e) => setForm((f) => ({ ...f, webhook_url: e.target.value }))}
          placeholder="https://firm.webhook.office.com/…"
        />
      </AdminField>
      <PickField
        label="Who may act from this channel"
        hint="Each person confirms the link in Conclave before it counts. A private room needs at least one."
      >
        {form.users.map((u, i) => (
          <div key={u.key} className="flex flex-wrap items-start gap-1.5">
            <input
              className="field-input flex-[1_1_200px]"
              aria-label={`Teams user ID ${i + 1}`}
              placeholder="Teams user ID"
              value={u.account}
              onChange={(e) => setUser(i, { account: e.target.value })}
            />
            <PersonPick
              label={`Person ${i + 1}`}
              value={u.person}
              onChange={(person) => setUser(i, { person })}
            />
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove line ${i + 1}`}
              onClick={() => setForm((f) => ({ ...f, users: f.users.filter((_, n) => n !== i) }))}
            >
              <X size={12} />
            </Button>
          </div>
        ))}
        <div>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setForm((f) => ({ ...f, users: [...f.users, { key: nextKey++, account: "", person: "" }] }))
            }
          >
            <Plus size={12} /> Add a person
          </Button>
        </div>
      </PickField>
      <div className="flex flex-wrap gap-4">
        <AdminToggle
          checked={form.post_agent_answers}
          onChange={(post_agent_answers) => setForm((f) => ({ ...f, post_agent_answers }))}
          label="Post agents’ answers"
        />
        <AdminToggle
          checked={form.post_approvals}
          onChange={(post_approvals) => setForm((f) => ({ ...f, post_approvals }))}
          label="Post approvals"
        />
      </div>
    </Modal>
  );
}

export function AdminBridgesTab({
  bindings,
  spaces,
  canViewPlatform = false,
  onChanged,
}: AdminBridgesTabProps) {
  const counts = useMemo(() => {
    let active = 0,
      paused = 0;
    for (const b of bindings) b.enabled ? active++ : paused++;
    return { active, paused, all: bindings.length };
  }, [bindings]);
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bindings.filter(
      (b) =>
        !(statusFilter === "active" && !b.enabled) &&
        !(statusFilter === "paused" && b.enabled) &&
        (!q ||
          [b.external_channel_name || "", b.external_channel_id, b.space_name || b.space_id].some((s) =>
            s.toLowerCase().includes(q),
          )),
    );
  }, [bindings, statusFilter, search]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ChannelBinding | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const {
    openEditor,
    setUser,
    oneTimeSecret,
    setOneTimeSecret,
    saving,
    saveBinding,
    busyId,
    runAction,
    deliveries,
    toggleDeliveries,
  } = useBridgeActions({ spaces, onChanged, setModalOpen, editing, setEditing, form, setForm });
  return (
    <div data-testid="conclave-admin-bridges-tab" className="flex flex-col gap-3">
      {canViewPlatform && <AdminChannelsSection />}

      {oneTimeSecret && (
        <AdminAlertBanner
          tone="success"
          onDismiss={() => setOneTimeSecret(null)}
          action={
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
          }
        >
          <strong>Signing secret:</strong> <code className="select-all">{oneTimeSecret.secret}</code>
          <div className="lbl">Copy it now. It isn’t shown again.</div>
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
        searchPlaceholder="Search channels or rooms…"
        searchAriaLabel="Search channel bridges"
        actions={
          <Button size="sm" variant="accent" onClick={() => openEditor()}>
            <Plus size={13} /> Connect a channel
          </Button>
        }
      />

      {filtered.length === 0 ? (
        <AdminEmptyState
          icon={<Link2 size={22} />}
          title="No channels connected"
          description="Connect a Microsoft Teams channel to a room, and answers and approvals can be posted there."
        />
      ) : (
        <BridgeList
          onChanged={onChanged}
          filtered={filtered}
          openEditor={openEditor}
          setOneTimeSecret={setOneTimeSecret}
          busyId={busyId}
          runAction={runAction}
          deliveries={deliveries}
          toggleDeliveries={toggleDeliveries}
        />
      )}

      <BridgeEditorModal
        spaces={spaces}
        modalOpen={modalOpen}
        setModalOpen={setModalOpen}
        editing={editing}
        form={form}
        setForm={setForm}
        setUser={setUser}
        saving={saving}
        saveBinding={saveBinding}
      />
    </div>
  );
}
