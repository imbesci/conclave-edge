import { Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { type Dispatch, type SetStateAction, useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type ConnectorConfig, type Division, type Space } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import { useFeature } from "@/lib/feature-flags";
import { dateTime } from "@/lib/utils";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/primitives";
import { NumberSelect, PickField, PickList } from "./AdminPickers";
import { AdminDetailsBox, AdminField, AdminSubRow, AdminToggle } from "./AdminPrimitives";
import { FileSourcesSection } from "./FileSourcesSection";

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
  replay_safe_tools: string[];
  read_only_tools: string;
  label_groups: string;
  is_public_data: boolean;
  timeout_seconds: string;
};

const EMPTY_CONN: ConnectorForm = {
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
  replay_safe_tools: [],
  read_only_tools: "",
  label_groups: "",
  is_public_data: false,
  timeout_seconds: "30",
};

type SignIn = ConnectorForm["auth_type"];
const SIGN_INS: { id: SignIn; label: string; short: string; about: string }[] = [
  {
    id: "bearer_secret",
    label: "One shared key",
    short: "Shared key",
    about:
      "You give Conclave a key once. It is kept encrypted and sent only to this server. Agents never see it, and nobody can read it back here.",
  },
  {
    id: "user_oauth",
    label: "Each person’s own key",
    short: "Each person’s own key",
    about:
      "There is no shared key. People add their own under Preferences, where it is kept encrypted, and agents reach only what that person can.",
  },
  {
    id: "broker_jwt",
    label: "No key: Conclave signs each call",
    short: "Signed by Conclave",
    about:
      "For a server you run. It checks a signature that lasts a few minutes, so there is no secret to hand over or replace.",
  },
  {
    id: "none",
    label: "No sign-in",
    short: "No sign-in",
    about: "Only for a server inside your own network that is open to Conclave.",
  },
];
const SCOPES = { global: "Everybody", divisions: "Only some divisions", spaces: "Only some rooms" } as const;
const seconds = (n: number) =>
  n === 1 ? "1 second" : n < 60 || n % 60 ? `${n} seconds` : n === 60 ? "1 minute" : `${n / 60} minutes`;
export const shortNameFrom = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, 24)
    .replace(/_+$/, "");
const origin = (url: string) => {
  try {
    return new URL(url.trim()).origin;
  } catch {
    return url.trim();
  }
};

type UseConnectorActionsOptions = {
  onChanged: () => void;
  setConnModal: Dispatch<SetStateAction<{ editing?: ConnectorConfig } | null>>;
  connSecretInput: string;
  setConnSecretInput: Dispatch<SetStateAction<string>>;
  connForm: ConnectorForm;
  setConnForm: Dispatch<SetStateAction<ConnectorForm>>;
};

function useConnectorActions({
  onChanged,
  setConnModal,
  connSecretInput,
  setConnSecretInput,
  connForm,
  setConnForm,
}: UseConnectorActionsOptions) {
  const openConnEdit = (c?: ConnectorConfig) => {
    setConnForm(
      c
        ? {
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
            replay_safe_tools: c.replay_safe_tools ?? [],
            read_only_tools: (c.read_only_tools ?? []).join(", "),
            label_groups: (c.label_groups ?? []).join(", "),
            is_public_data: Boolean(c.is_public_data),
            timeout_seconds: String(c.timeout_seconds ?? 30),
          }
        : EMPTY_CONN,
    );
    setConnSecretInput("");
    setConnModal(c ? { editing: c } : {});
  };
  const [connSaving, setConnSaving] = useState(false);
  const saveConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    const sid = connForm.server_id.trim().toLowerCase();
    if (!sid || !connForm.url.trim() || connSaving) return;
    if (connForm.rollout_scope === "divisions" && connForm.allowed_divisions.length === 0)
      return void toast.error("Tick at least one division.");
    if (connForm.rollout_scope === "spaces" && connForm.allowed_spaces.length === 0)
      return void toast.error("Tick at least one room.");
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
        replay_safe_tools: connForm.replay_safe_tools,
        read_only_tools: connForm.read_only_tools
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        label_groups: connForm.label_groups
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        is_public_data: connForm.is_public_data,
        timeout_seconds: Number(connForm.timeout_seconds) || 30,
      });
      if (connForm.auth_type === "bearer_secret" && connSecretInput.trim()) {
        await api.setConnectorSecret(sid, connSecretInput.trim());
        setConnSecretInput("");
      }
      toast.success(`Saved ${connForm.display_name.trim() || sid}`);
      setConnModal(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not save connector");
    } finally {
      setConnSaving(false);
    }
  };
  const [connSecretBusy, setConnSecretBusy] = useState(false);
  const clearConnectorSecret = async (serverId: string) => {
    if (connSecretBusy) return;
    setConnSecretBusy(true);
    try {
      await api.deleteConnectorSecret(serverId);
      setConnModal((prev) =>
        prev?.editing ? { editing: { ...prev.editing, has_secret: false, secret_hint: "" } } : prev,
      );
      toast.success("Deleted the saved key");
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete the key");
    } finally {
      setConnSecretBusy(false);
    }
  };
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const refreshConnectorTools = async (serverId: string) => {
    if (refreshingId) return;
    setRefreshingId(serverId);
    try {
      const res = await api.refreshConnector(serverId);
      if (res.ok) toast.success(res.tools.length === 1 ? "Found 1 tool" : `Found ${res.tools.length} tools`);
      else toast.error(`Could not read its tools: ${res.error || "it can’t be reached"}`);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || `Could not refresh ${serverId}`);
    } finally {
      setRefreshingId(null);
    }
  };
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const deleteConnector = async (serverId: string) => {
    if (deletingId) return;
    const yes = await confirmDialog({
      title: "Delete this connector?",
      body: "Agents lose its tools, and any keys kept for it are deleted.",
      confirm: "Delete",
      danger: true,
    });
    if (!yes) return;
    setDeletingId(serverId);
    try {
      await api.deleteConnector(serverId);
      toast.success("Deleted the connector");
      setConnModal(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || `Could not delete ${serverId}`);
    } finally {
      setDeletingId(null);
    }
  };
  return {
    openConnEdit,
    connSaving,
    saveConnector,
    connSecretBusy,
    clearConnectorSecret,
    refreshingId,
    refreshConnectorTools,
    deletingId,
    deleteConnector,
  };
}

type ConnectorListSectionProps = {
  divisions: Division[];
  mayEdit: boolean;
  canCustomConnectors: boolean;
  visibleConnectors: ConnectorConfig[];
  connSearch: string;
  setConnSearch: Dispatch<SetStateAction<string>>;
  filteredConnectors: ConnectorConfig[];
  openConnEdit: (c?: ConnectorConfig) => void;
  refreshingId: string | null;
  refreshConnectorTools: (serverId: string) => Promise<void>;
};

function ConnectorListSection({
  divisions,
  mayEdit,
  canCustomConnectors,
  visibleConnectors,
  connSearch,
  setConnSearch,
  filteredConnectors,
  openConnEdit,
  refreshingId,
  refreshConnectorTools,
}: ConnectorListSectionProps) {
  return (
    <section className="page-sec">
      <div className="page-sec-head">
        <h2 className="page-sec-title">Tools for agents</h2>
        <div className="flex flex-wrap items-center gap-2">
          {visibleConnectors.length > 8 && (
            <div className="page-search">
              <Search size={14} />
              <input
                aria-label="Find a connector"
                value={connSearch}
                onChange={(e) => setConnSearch(e.target.value)}
                placeholder="Find a connector…"
              />
            </div>
          )}
          {mayEdit && canCustomConnectors && (
            <Button size="sm" variant="outline" onClick={() => openConnEdit()}>
              <Plus size={13} /> Add connector
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-[7px]">
        {filteredConnectors.length === 0 ? (
          <div className="row-list">
            <div className="list-row lbl">
              {connSearch.trim()
                ? "No connector matches."
                : canCustomConnectors
                  ? "None yet. Add an MCP server by its address, and agents can use its tools from their next run."
                  : "Custom connectors are currently disabled."}
            </div>
          </div>
        ) : (
          filteredConnectors.map((c) => {
            const tools = c.catalog_tools ?? [];
            const accessMode = c.access_mode ?? "read_only";
            const authType = c.auth_type ?? "broker_jwt";
            const isRefreshing = refreshingId === c.server_id;
            const isBuiltin = KNOWN_SERVERS.includes(c.server_id);
            return (
              <AdminSubRow key={c.server_id} className="flex-col items-stretch gap-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-[1_1_220px]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <strong>{c.display_name}</strong>
                      {!c.enabled && <span className="state lbl">Off</span>}
                      {c.enabled && c.catalog_error && (
                        <span className="state lbl is-bad">Can’t be reached</span>
                      )}
                      {c.enabled && authType === "bearer_secret" && !c.has_secret && (
                        <span className="state lbl is-warn">Needs a key</span>
                      )}
                    </div>
                    <div className="lbl mt-0.5">
                      {[
                        accessMode === "read_write" ? "Reads and changes" : "Reads only",
                        c.rollout_scope === "divisions"
                          ? divisions
                              .filter((d) => c.allowed_divisions.includes(d.division_id))
                              .map((d) => d.display_name)
                              .join(", ") || SCOPES.divisions
                          : c.rollout_scope === "spaces"
                            ? SCOPES.spaces
                            : SCOPES.global,
                        `${SIGN_INS.find((x) => x.id === authType)?.short}${authType === "bearer_secret" && c.has_secret && c.secret_hint ? ` (${c.secret_hint})` : ""}`,
                        (c.label_groups ?? []).length > 0
                          ? `Groups: ${(c.label_groups ?? []).join(", ")}`
                          : c.is_public_data
                            ? "Public data"
                            : "",
                        tools.length > 0 && (tools.length === 1 ? "1 tool" : `${tools.length} tools`),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    {c.description && <div className="lbl mt-[3px] text-[var(--text)]">{c.description}</div>}
                    <div className="lbl mt-0.5 [overflow-wrap:anywhere]">
                      {c.url}
                      {c.catalog_synced_at ? ` · tools read ${dateTime(c.catalog_synced_at)}` : ""}
                    </div>
                    {c.catalog_error && (
                      <div className="lbl mt-[3px] text-[var(--alert-ink)]">{c.catalog_error}</div>
                    )}
                  </div>
                  {mayEdit && (
                    <div className="flex max-w-full flex-wrap items-center gap-1">
                      {(canCustomConnectors || isBuiltin) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={Boolean(refreshingId)}
                          onClick={() => void refreshConnectorTools(c.server_id)}
                        >
                          <RefreshCw size={12} className={isRefreshing ? "animate-spin" : undefined} />
                          {isRefreshing ? "Reading…" : "Refresh tools"}
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => openConnEdit(c)}>
                        <Pencil size={12} /> Edit
                      </Button>
                    </div>
                  )}
                </div>
                {tools.length > 0 && (
                  <details className="lbl pl-0.5">
                    <summary className="cursor-pointer select-none">See its tools</summary>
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
          })
        )}
      </div>
    </section>
  );
}

type DeleteConnectorButtonProps = {
  connModal: { editing?: ConnectorConfig } | null;
  setConnModal: Dispatch<SetStateAction<{ editing?: ConnectorConfig } | null>>;
  connSaving: boolean;
  deletingId: string | null;
  deleteConnector: (serverId: string) => Promise<void>;
};

function DeleteConnectorButton({
  connModal,
  setConnModal,
  connSaving,
  deletingId,
  deleteConnector,
}: DeleteConnectorButtonProps) {
  return (
    <>
      <div>
        {connModal?.editing && !KNOWN_SERVERS.includes(connModal.editing.server_id) && (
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
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setConnModal(null)}>
          Cancel
        </Button>
        <Button type="submit" variant="accent" disabled={connSaving}>
          {connSaving ? "Saving…" : "Save connector"}
        </Button>
      </div>
    </>
  );
}

type ConnectorNameFieldsProps = {
  connForm: ConnectorForm;
  set: (patch: Partial<ConnectorForm>) => void;
  editing: ConnectorConfig | undefined;
};

function ConnectorNameFields({ connForm, set, editing }: ConnectorNameFieldsProps) {
  return (
    <div className="form-row-2">
      <AdminField label="Name">
        <input
          required
          value={connForm.display_name}
          placeholder="NetSuite"
          onChange={(e) =>
            set({
              display_name: e.target.value,
              ...(!editing && connForm.server_id === shortNameFrom(connForm.display_name)
                ? { server_id: shortNameFrom(e.target.value) }
                : {}),
            })
          }
        />
      </AdminField>
      <AdminField
        label="Short name"
        hint={
          editing
            ? undefined
            : `Its tools are called ${connForm.server_id || "netsuite"}.something. This can’t be changed later.`
        }
      >
        <input
          required
          minLength={2}
          maxLength={24}
          pattern="[a-z][a-z0-9_\-]+"
          title="Small letters, digits, _ and -"
          disabled={Boolean(editing)}
          value={connForm.server_id}
          onChange={(e) => set({ server_id: e.target.value.toLowerCase() })}
          placeholder="netsuite"
        />
      </AdminField>
    </div>
  );
}

type ConnectorSignInFieldsProps = {
  connSecretInput: string;
  setConnSecretInput: Dispatch<SetStateAction<string>>;
  connForm: ConnectorForm;
  connSecretBusy: boolean;
  clearConnectorSecret: (serverId: string) => Promise<void>;
  set: (patch: Partial<ConnectorForm>) => void;
  editing: ConnectorConfig | undefined;
};

function ConnectorSignInFields({
  connSecretInput,
  setConnSecretInput,
  connForm,
  connSecretBusy,
  clearConnectorSecret,
  set,
  editing,
}: ConnectorSignInFieldsProps) {
  return (
    <PickField label="How Conclave signs in to it">
      <div className="row-list" role="radiogroup" aria-label="How Conclave signs in to it">
        {SIGN_INS.map((o) => {
          const on = connForm.auth_type === o.id;
          return (
            <div key={o.id} className="pick-group">
              <label className="pick-row">
                <input
                  type="radio"
                  name="conn-sign-in"
                  checked={on}
                  onChange={() => set({ auth_type: o.id })}
                />
                <span className="min-w-0 flex-1">
                  <span className="block">{o.label}</span>
                  <span className="lbl block">{o.about}</span>
                </span>
              </label>
              {on && o.id === "bearer_secret" && (
                <div className="flex flex-wrap items-center gap-1.5 pr-3 pb-3 pl-[35px]">
                  <input
                    type="password"
                    autoComplete="new-password"
                    aria-label="Key"
                    className="h-[34px] min-w-0 flex-[1_1_200px] rounded-lg border border-[var(--input)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--text)]"
                    value={connSecretInput}
                    onChange={(e) => setConnSecretInput(e.target.value)}
                    placeholder={
                      editing?.has_secret
                        ? `Saved (${editing.secret_hint || "hidden"}). Paste a new one to replace it`
                        : "Paste the key or token from the service"
                    }
                  />
                  {editing?.has_secret && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={connSecretBusy}
                      onClick={() => void clearConnectorSecret(editing.server_id)}
                    >
                      Delete the key
                    </Button>
                  )}
                </div>
              )}
              {on && o.id === "user_oauth" && (
                <div className="pr-3 pb-3 pl-[35px]">
                  <AdminToggle
                    checked={connForm.allow_shared_room_reads}
                    onChange={(allow_shared_room_reads) => set({ allow_shared_room_reads })}
                    label="Also in shared rooms, where others see what was read"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </PickField>
  );
}

type ConnectorClassificationProps = { connForm: ConnectorForm; set: (patch: Partial<ConnectorForm>) => void };

function ConnectorClassification({ connForm, set }: ConnectorClassificationProps) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2">
      <div className="lbl font-semibold">
        Data classification (required — choose either restricted groups OR public data)
      </div>
      <AdminToggle
        checked={connForm.is_public_data}
        onChange={(is_public_data) =>
          set({ is_public_data, ...(is_public_data ? { label_groups: "" } : {}) })
        }
        label="Firmwide / public data (no restricted access groups)"
      />
      {!connForm.is_public_data && (
        <AdminField label="Required access groups (comma-separated group IDs)">
          <input
            value={connForm.label_groups}
            onChange={(e) => set({ label_groups: e.target.value })}
            placeholder="deal_titan, ib_mna"
          />
        </AdminField>
      )}
    </div>
  );
}

type ConnectorPermissionFieldsProps = {
  connForm: ConnectorForm;
  set: (patch: Partial<ConnectorForm>) => void;
};

function ConnectorPermissionFields({ connForm, set }: ConnectorPermissionFieldsProps) {
  return (
    <div className="form-row-2">
      <AdminField
        label="What agents may do with it"
        hint={
          connForm.access_mode === "read_write"
            ? "Somebody approves each change, unless an approval rule says otherwise."
            : undefined
        }
      >
        <select
          value={connForm.access_mode}
          onChange={(e) => set({ access_mode: e.target.value as ConnectorForm["access_mode"] })}
        >
          <option value="read_only">Only read</option>
          <option value="read_write">Read and make changes</option>
        </select>
      </AdminField>
      <AdminField label="Who can use it">
        <select
          value={connForm.rollout_scope}
          onChange={(e) => set({ rollout_scope: e.target.value as ConnectorForm["rollout_scope"] })}
        >
          {Object.entries(SCOPES).map(([id, words]) => (
            <option key={id} value={id}>
              {words}
            </option>
          ))}
        </select>
      </AdminField>
    </div>
  );
}

type ConnectorAdvancedDetailsProps = {
  connForm: ConnectorForm;
  set: (patch: Partial<ConnectorForm>) => void;
  itsTools: { id: string; label: string; about: string | undefined }[];
};

function ConnectorAdvancedDetails({ connForm, set, itsTools }: ConnectorAdvancedDetailsProps) {
  return (
    <AdminDetailsBox summary="More">
      <div className="mt-2.5 flex flex-col gap-3">
        <AdminField label="Advice for agents (optional)">
          <textarea
            rows={2}
            className="w-full resize-y"
            value={connForm.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
            placeholder="Check that the purchase order matches before you post a bill."
          />
        </AdminField>
        <AdminField label="Give up on a call after">
          <NumberSelect
            presets={[10, 30, 60, 120, 300]}
            words={seconds}
            value={connForm.timeout_seconds}
            onChange={(timeout_seconds) => set({ timeout_seconds })}
          />
        </AdminField>
        <PickField
          label="Tools that only read"
          hint={
            itsTools.length
              ? "These run without approval, and are tried again when something goes wrong."
              : undefined
          }
        >
          {itsTools.length ? (
            <PickList
              label="Tools that only read"
              options={itsTools}
              value={connForm.replay_safe_tools}
              onChange={(replay_safe_tools) => set({ replay_safe_tools })}
            />
          ) : (
            <span className="lbl">
              Save the connector and press “Refresh tools”. Then you can tick them here.
            </span>
          )}
        </PickField>
      </div>
    </AdminDetailsBox>
  );
}

type EditConnectorModalProps = {
  divisions: Division[];
  spaces: Space[];
  connForm: ConnectorForm;
  connModal: { editing?: ConnectorConfig } | null;
  setConnModal: Dispatch<SetStateAction<{ editing?: ConnectorConfig } | null>>;
  connSecretInput: string;
  setConnSecretInput: Dispatch<SetStateAction<string>>;
  connSaving: boolean;
  saveConnector: (e: React.FormEvent) => Promise<undefined>;
  connSecretBusy: boolean;
  clearConnectorSecret: (serverId: string) => Promise<void>;
  deletingId: string | null;
  deleteConnector: (serverId: string) => Promise<void>;
  set: (patch: Partial<ConnectorForm>) => void;
  editing: ConnectorConfig | undefined;
  losesKey: boolean;
  itsTools: { id: string; label: string; about: string | undefined }[];
};

function EditConnectorModal({
  divisions,
  spaces,
  connForm,
  connModal,
  setConnModal,
  connSecretInput,
  setConnSecretInput,
  connSaving,
  saveConnector,
  connSecretBusy,
  clearConnectorSecret,
  deletingId,
  deleteConnector,
  set,
  editing,
  losesKey,
  itsTools,
}: EditConnectorModalProps) {
  return (
    <Modal
      open={Boolean(connModal)}
      onOpenChange={(v) => !v && setConnModal(null)}
      title={editing ? `Edit ${editing.display_name}` : "Add a connector"}
      ariaLabel="Connector editor"
      formId="conn-editor-form"
      onSubmit={(e) => void saveConnector(e)}
      footerClassName="justify-between"
      footer={
        <DeleteConnectorButton
          connModal={connModal}
          setConnModal={setConnModal}
          connSaving={connSaving}
          deletingId={deletingId}
          deleteConnector={deleteConnector}
        />
      }
    >
      <ConnectorNameFields connForm={connForm} set={set} editing={editing} />
      <AdminField label="Address" hint="An MCP server over HTTP.">
        <input
          required
          value={connForm.url}
          onChange={(e) => set({ url: e.target.value })}
          placeholder="https://mcp.example.com/mcp"
        />
      </AdminField>
      <AdminField label="What it is for" hint="Agents read this when they decide which tools to use.">
        <input
          value={connForm.description}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="Vendor invoices, purchase orders and balances"
        />
      </AdminField>

      <ConnectorSignInFields
        connSecretInput={connSecretInput}
        setConnSecretInput={setConnSecretInput}
        connForm={connForm}
        connSecretBusy={connSecretBusy}
        clearConnectorSecret={clearConnectorSecret}
        set={set}
        editing={editing}
      />
      {!KNOWN_SERVERS.includes(connForm.server_id.trim().toLowerCase()) &&
        (connForm.access_mode === "read_only" ||
          (connForm.auth_type === "user_oauth" && connForm.allow_shared_room_reads)) && (
          <AdminField
            label={
              connForm.auth_type === "user_oauth" && connForm.allow_shared_room_reads
                ? "Read-only tool allowlist * (comma-separated, required for shared rooms)"
                : "Read-only tool allowlist (optional, comma-separated; leave blank to allow all tools)"
            }
          >
            <input
              value={connForm.read_only_tools}
              onChange={(e) => set({ read_only_tools: e.target.value })}
              placeholder="search, get, list_items"
            />
          </AdminField>
        )}
      {connForm.auth_type !== "user_oauth" &&
        !KNOWN_SERVERS.includes(connForm.server_id.trim().toLowerCase()) && (
          <ConnectorClassification connForm={connForm} set={set} />
        )}
      {losesKey && !connSecretInput.trim() && (
        <span role="status" className="lbl text-[var(--warn-ink)]">
          Saving this deletes the saved key, so it can’t be sent to another place.
        </span>
      )}

      <ConnectorPermissionFields connForm={connForm} set={set} />
      {connForm.rollout_scope === "divisions" && (
        <PickList
          label="Divisions"
          options={divisions.map((d) => ({ id: d.division_id, label: d.display_name }))}
          value={connForm.allowed_divisions}
          onChange={(allowed_divisions) => set({ allowed_divisions })}
        />
      )}
      {connForm.rollout_scope === "spaces" && (
        <PickList
          label="Rooms"
          options={spaces.map((s) => ({ id: s.space_id, label: s.name }))}
          value={connForm.allowed_spaces}
          onChange={(allowed_spaces) => set({ allowed_spaces })}
        />
      )}
      <AdminToggle
        checked={connForm.enabled}
        onChange={(enabled) => set({ enabled })}
        label="Agents can use it now"
      />

      <ConnectorAdvancedDetails connForm={connForm} set={set} itsTools={itsTools} />
    </Modal>
  );
}

export function AdminConnectorsTab({
  connectors,
  divisions,
  spaces,
  mayEdit,
  onChanged,
}: AdminConnectorsTabProps) {
  const canCustomConnectors = useFeature("custom_connectors");
  const canExternalFileSources = useFeature("external_file_sources");
  const visibleConnectors = useMemo(
    () =>
      canCustomConnectors
        ? connectors
        : connectors.filter((c) => KNOWN_SERVERS.includes(c.server_id) || c.enabled),
    [connectors, canCustomConnectors],
  );
  const [connSearch, setConnSearch] = useState("");
  const filteredConnectors = useMemo(() => {
    const q = connSearch.trim().toLowerCase();
    return q
      ? visibleConnectors.filter((c) =>
          [c.server_id, c.display_name, c.url].some((s) => s.toLowerCase().includes(q)),
        )
      : visibleConnectors;
  }, [visibleConnectors, connSearch]);
  const [connForm, setConnForm] = useState<ConnectorForm>(EMPTY_CONN);
  const [connModal, setConnModal] = useState<{ editing?: ConnectorConfig } | null>(null);
  const [connSecretInput, setConnSecretInput] = useState("");
  const {
    openConnEdit,
    connSaving,
    saveConnector,
    connSecretBusy,
    clearConnectorSecret,
    refreshingId,
    refreshConnectorTools,
    deletingId,
    deleteConnector,
  } = useConnectorActions({
    onChanged,
    setConnModal,
    connSecretInput,
    setConnSecretInput,
    connForm,
    setConnForm,
  });
  const set = (patch: Partial<ConnectorForm>) => setConnForm((f) => ({ ...f, ...patch }));
  const editing = connModal?.editing;
  const losesKey =
    Boolean(editing?.has_secret) &&
    (connForm.auth_type !== "bearer_secret" || origin(connForm.url) !== origin(editing!.url));
  const itsTools = [
    ...(editing?.catalog_tools ?? []).map((t) => ({
      id: `${editing!.server_id}.${t.name}`,
      label: t.name,
      about: t.description,
    })),
    ...connForm.replay_safe_tools
      .filter((t) => !(editing?.catalog_tools ?? []).some((x) => `${editing!.server_id}.${x.name}` === t))
      .map((t) => ({ id: t, label: t, about: "Not in its list of tools now" })),
  ];
  return (
    <div data-testid="conclave-admin-connectors-tab" className="flex flex-col gap-4">
      {mayEdit && canExternalFileSources && <FileSourcesSection />}

      <ConnectorListSection
        divisions={divisions}
        mayEdit={mayEdit}
        canCustomConnectors={canCustomConnectors}
        visibleConnectors={visibleConnectors}
        connSearch={connSearch}
        setConnSearch={setConnSearch}
        filteredConnectors={filteredConnectors}
        openConnEdit={openConnEdit}
        refreshingId={refreshingId}
        refreshConnectorTools={refreshConnectorTools}
      />

      <EditConnectorModal
        divisions={divisions}
        spaces={spaces}
        connForm={connForm}
        connModal={connModal}
        setConnModal={setConnModal}
        connSecretInput={connSecretInput}
        setConnSecretInput={setConnSecretInput}
        connSaving={connSaving}
        saveConnector={saveConnector}
        connSecretBusy={connSecretBusy}
        clearConnectorSecret={clearConnectorSecret}
        deletingId={deletingId}
        deleteConnector={deleteConnector}
        set={set}
        editing={editing}
        losesKey={losesKey}
        itsTools={itsTools}
      />
    </div>
  );
}
