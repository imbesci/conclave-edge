import { type ConnectorConfig, api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { EMPTY_CONN } from "./connectors-constants";
import type { ConnectorForm } from "./connectors-types";

type UseConnectorActionsOptions = {
  onChanged: () => void;
  setConnModal: Dispatch<SetStateAction<{ editing?: ConnectorConfig } | null>>;
  connSecretInput: string;
  setConnSecretInput: Dispatch<SetStateAction<string>>;
  connForm: ConnectorForm;
  setConnForm: Dispatch<SetStateAction<ConnectorForm>>;
};

type UseConnectorSavingOptions = {
  onChanged: () => void;
  setConnModal: Dispatch<SetStateAction<{ editing?: ConnectorConfig } | null>>;
  connSecretInput: string;
  setConnSecretInput: Dispatch<SetStateAction<string>>;
  connForm: ConnectorForm;
};

function useConnectorSaving({
  onChanged,
  setConnModal,
  connSecretInput,
  setConnSecretInput,
  connForm,
}: UseConnectorSavingOptions) {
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
  return {
    connSaving,
    saveConnector,
    connSecretBusy,
    clearConnectorSecret,
    refreshingId,
    refreshConnectorTools,
  };
}

export function useConnectorActions({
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
  const {
    connSaving,
    saveConnector,
    connSecretBusy,
    clearConnectorSecret,
    refreshingId,
    refreshConnectorTools,
  } = useConnectorSaving({ onChanged, setConnModal, connSecretInput, setConnSecretInput, connForm });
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
