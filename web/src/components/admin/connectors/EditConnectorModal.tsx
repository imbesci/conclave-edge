import { Button } from "@/components/ui/Button";
import type { ConnectorConfig, Division, Space } from "@/lib/api";
import { Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ConnectorSignInFields } from "./ConnectorSignInFields";
import { useConnectorActions } from "./useConnectorActions";
import { AdminToggle } from "../shared/AdminToggle";
import { AdminField } from "../shared/AdminFields";
import { KNOWN_SERVERS, SCOPES } from "./connectors-constants";
import type { ConnectorForm } from "./connectors-types";
import { Modal } from "@/components/ui/Modal";
import { PickList } from "../pickers/AdmissionPicker";
import { ConnectorAdvancedDetails } from "./ConnectorAdvancedDetails";

export const shortNameFrom = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, 24)
    .replace(/_+$/, "");
type DeleteConnectorButtonProps = {
  connModal: { editing?: ConnectorConfig } | null;
  setConnModal: Dispatch<SetStateAction<{ editing?: ConnectorConfig } | null>>;
  connectorActions: ReturnType<typeof useConnectorActions>;
};
export function DeleteConnectorButton({
  connModal,
  setConnModal,
  connectorActions,
}: DeleteConnectorButtonProps) {
  const { connSaving, deletingId, deleteConnector } = connectorActions;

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
export function ConnectorNameFields({ connForm, set, editing }: ConnectorNameFieldsProps) {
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
type EditConnectorModalProps = {
  divisions: Division[];
  spaces: Space[];
  connForm: ConnectorForm;
  connModal: { editing?: ConnectorConfig } | null;
  setConnModal: Dispatch<SetStateAction<{ editing?: ConnectorConfig } | null>>;
  connSecretInput: string;
  setConnSecretInput: Dispatch<SetStateAction<string>>;
  connectorActions: ReturnType<typeof useConnectorActions>;
  set: (patch: Partial<ConnectorForm>) => void;
  editing: ConnectorConfig | undefined;
  losesKey: boolean;
  itsTools: { id: string; label: string; about: string | undefined }[];
};
type AddressFieldProps = { connForm: ConnectorForm; set: (patch: Partial<ConnectorForm>) => void };

function AddressField({ connForm, set }: AddressFieldProps) {
  return (
    <AdminField label="Address" hint="An MCP server over HTTP.">
      <input
        required
        value={connForm.url}
        onChange={(e) => set({ url: e.target.value })}
        placeholder="https://mcp.example.com/mcp"
      />
    </AdminField>
  );
}

type SignInFieldsProps = {
  connForm: ConnectorForm;
  connSecretInput: string;
  setConnSecretInput: Dispatch<SetStateAction<string>>;
  set: (patch: Partial<ConnectorForm>) => void;
  editing: ConnectorConfig | undefined;
  connSecretBusy: boolean;
  clearConnectorSecret: (serverId: string) => Promise<void>;
};

function SignInFields({
  connForm,
  connSecretInput,
  setConnSecretInput,
  set,
  editing,
  connSecretBusy,
  clearConnectorSecret,
}: SignInFieldsProps) {
  return (
    <ConnectorSignInFields
      connSecretInput={connSecretInput}
      setConnSecretInput={setConnSecretInput}
      connForm={connForm}
      connSecretBusy={connSecretBusy}
      clearConnectorSecret={clearConnectorSecret}
      set={set}
      editing={editing}
    />
  );
}

type ToolAllowlistFieldProps = { connForm: ConnectorForm; set: (patch: Partial<ConnectorForm>) => void };

function ToolAllowlistField({ connForm, set }: ToolAllowlistFieldProps) {
  return (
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
  );
}

export function EditConnectorModal({
  divisions,
  spaces,
  connForm,
  connModal,
  setConnModal,
  connSecretInput,
  setConnSecretInput,
  connectorActions,
  set,
  editing,
  losesKey,
  itsTools,
}: EditConnectorModalProps) {
  const { saveConnector, connSecretBusy, clearConnectorSecret } = connectorActions;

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
          connectorActions={connectorActions}
        />
      }
    >
      <ConnectorNameFields connForm={connForm} set={set} editing={editing} />
      <AddressField connForm={connForm} set={set} />
      <AdminField label="What it is for" hint="Agents read this when they decide which tools to use.">
        <input
          value={connForm.description}
          onChange={(e) => set({ description: e.target.value })}
          placeholder="Vendor invoices, purchase orders and balances"
        />
      </AdminField>

      <SignInFields
        connForm={connForm}
        connSecretInput={connSecretInput}
        setConnSecretInput={setConnSecretInput}
        set={set}
        editing={editing}
        connSecretBusy={connSecretBusy}
        clearConnectorSecret={clearConnectorSecret}
      />
      {!KNOWN_SERVERS.includes(connForm.server_id.trim().toLowerCase()) &&
        (connForm.access_mode === "read_only" ||
          (connForm.auth_type === "user_oauth" && connForm.allow_shared_room_reads)) && (
          <ToolAllowlistField connForm={connForm} set={set} />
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
