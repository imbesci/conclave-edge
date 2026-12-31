import { confirmDialog } from "@/lib/interface/confirm";
import { disableBrowserPush, enableBrowserPush } from "@/lib/notifications/browser-push";
import { notificationsApi, CHANNEL_LABELS } from "@/lib/notifications/notifications-api";
import { type NotificationSettings, type OutsideChannel } from "@/lib/notifications/notification-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import type { Draft } from "./notification-settings-types";

type UseNotificationSettingsOptions = {
  me: string;
  draft: Draft | null;
  setDraft: Dispatch<SetStateAction<Draft | null>>;
  settings: NotificationSettings | null;
  setSettings: Dispatch<SetStateAction<NotificationSettings | null>>;
  hydrate: (s: NotificationSettings) => void;
  pushEndpoint: string | null;
  setPushEndpoint: Dispatch<SetStateAction<string | null>>;
};
type UseSettingsSavingOptions = {
  me: string;
  draft: Draft | null;
  settings: NotificationSettings | null;
  setSettings: Dispatch<SetStateAction<NotificationSettings | null>>;
  hydrate: (s: NotificationSettings) => void;
  pushEndpoint: string | null;
  setPushEndpoint: Dispatch<SetStateAction<string | null>>;
};

function useSettingsSaving({
  me,
  draft,
  settings,
  setSettings,
  hydrate,
  pushEndpoint,
  setPushEndpoint,
}: UseSettingsSavingOptions) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !draft) return;
    setSaveError(null);
    if (draft.brief_enabled && draft.brief_days.length === 0) {
      setSaveError("Choose at least one day of the week for the morning brief.");
      return;
    }
    setSaving(true);
    try {
      hydrate(await notificationsApi.saveSettings(draft));
      toast.success("Notification settings saved");
    } catch (err) {
      const msg = (err as Error).message || "Could not save notification settings.";
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };
  const [pushBusy, setPushBusy] = useState(false);
  const handleTogglePush = async () => {
    if (!settings?.push_key || pushBusy) return;
    setPushBusy(true);
    setSaveError(null);
    try {
      if (pushEndpoint) {
        await disableBrowserPush();
        setPushEndpoint(null);
        toast.success("Push notifications turned off on this device");
      } else {
        setPushEndpoint(await enableBrowserPush(me, settings.push_key));
        toast.success("Push notifications enabled on this device");
      }
      setSettings(await notificationsApi.settings());
    } catch (err) {
      const msg = (err as Error).message || "Could not update browser push on this device.";
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setPushBusy(false);
    }
  };
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const handleUnlinkChat = async (provider: "teams") => {
    const label = CHANNEL_LABELS[provider];
    if (
      !(await confirmDialog({
        title: `Disconnect your ${label} account?`,
        body: `Conclave will stop sending you messages in ${label}.`,
        confirm: "Disconnect",
        danger: true,
      }))
    ) {
      return;
    }
    setUnlinking(provider);
    try {
      await notificationsApi.unlinkChat(provider);
      toast.success(`${label} account disconnected`);
      setSettings(await notificationsApi.settings());
    } catch (err) {
      toast.error((err as Error).message || `Could not disconnect ${label}`);
    } finally {
      setUnlinking(null);
    }
  };
  return { saving, saveError, handleSave, pushBusy, handleTogglePush, unlinking, handleUnlinkChat };
}

export function useNotificationSettings({
  me,
  draft,
  setDraft,
  settings,
  setSettings,
  hydrate,
  pushEndpoint,
  setPushEndpoint,
}: UseNotificationSettingsOptions) {
  const toggleMatrix = (catId: string, ch: OutsideChannel) =>
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            channels: {
              ...prev.channels,
              [catId]: {
                ...(prev.channels[catId] ?? { push: false, email: false, teams: false }),
                [ch]: !prev.channels[catId]?.[ch],
              },
            },
          }
        : prev,
    );
  const { saving, saveError, handleSave, pushBusy, handleTogglePush, unlinking, handleUnlinkChat } =
    useSettingsSaving({ me, draft, settings, setSettings, hydrate, pushEndpoint, setPushEndpoint });
  return {
    toggleMatrix,
    saving,
    saveError,
    handleSave,
    pushBusy,
    handleTogglePush,
    unlinking,
    handleUnlinkChat,
  };
}
