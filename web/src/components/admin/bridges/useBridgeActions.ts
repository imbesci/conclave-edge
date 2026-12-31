import type { ChannelBindingForm } from "./bridge-types";
import { type Space, type ChannelBinding, api, type ChannelDelivery } from "@/lib/api";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { nextUserKey, EMPTY_FORM } from "./bridges-constants";

type UseBridgeActionsOptions = {
  spaces: Space[];
  onChanged: () => void;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: ChannelBinding | null;
  setEditing: Dispatch<SetStateAction<ChannelBinding | null>>;
  form: ChannelBindingForm;
  setForm: Dispatch<SetStateAction<ChannelBindingForm>>;
};

type UseBridgeEditingOptions = {
  spaces: Space[];
  onChanged: () => void;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: ChannelBinding | null;
  setEditing: Dispatch<SetStateAction<ChannelBinding | null>>;
  form: ChannelBindingForm;
  setForm: Dispatch<SetStateAction<ChannelBindingForm>>;
};

function useBridgeEditing({
  spaces,
  onChanged,
  setModalOpen,
  editing,
  setEditing,
  form,
  setForm,
}: UseBridgeEditingOptions) {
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
              key: nextUserKey(),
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
  return { openEditor, setUser, oneTimeSecret, setOneTimeSecret, saving, saveBinding, busyId, runAction };
}

export function useBridgeActions({
  spaces,
  onChanged,
  setModalOpen,
  editing,
  setEditing,
  form,
  setForm,
}: UseBridgeActionsOptions) {
  const { openEditor, setUser, oneTimeSecret, setOneTimeSecret, saving, saveBinding, busyId, runAction } =
    useBridgeEditing({ spaces, onChanged, setModalOpen, editing, setEditing, form, setForm });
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
