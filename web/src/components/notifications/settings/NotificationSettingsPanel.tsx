import { Check, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useFeature } from "@/lib/account/feature-flags";
import { currentPushEndpoint } from "@/lib/notifications/browser-push";
import { notificationsApi } from "@/lib/notifications/notifications-api";
import { type NotificationSettings, type OutsideChannel } from "@/lib/notifications/notification-types";
import { Button } from "@/components/ui/Button";
import { MorningBriefCard } from "./MorningBriefCard";
import type { Draft } from "./notification-settings-types";
import { useNotificationSettings } from "./useNotificationSettings";
import { DeliveryMatrixCard } from "./DeliveryMatrixCard";
import { BrowserPushCard } from "./BrowserPushCard";
import { ChatAccountsCard } from "./ChatAccountsCard";
import { QuietHoursCard } from "./QuietHoursCard";

const FALLBACK_ZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Europe/Zurich",
  "Asia/Hong_Kong",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

function getTimeZones(current: string): string[] {
  let zones = FALLBACK_ZONES;
  try {
    const supported = (
      Intl as unknown as { supportedValuesOf?: (k: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    if (supported?.length) zones = supported;
  } catch {}
  const set = new Set<string>(zones);
  if (current) set.add(current);
  try {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (local) set.add(local);
  } catch {}
  return Array.from(set).sort();
}

function toDraft(s: NotificationSettings): Draft {
  const channels: Record<string, Record<OutsideChannel, boolean>> = {};
  for (const c of s.categories) channels[c.id] = { ...c.channels };
  let fallbackTz = "UTC";
  try {
    fallbackTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {}
  return {
    channels,
    time_zone: s.time_zone || fallbackTz,
    quiet_enabled: s.quiet_enabled,
    quiet_start: s.quiet_start,
    quiet_end: s.quiet_end,
    urgent_in_quiet: s.urgent_in_quiet,
    brief_enabled: s.brief_enabled,
    brief_time: s.brief_time,
    brief_days: s.brief_days,
    brief_channels: s.brief_channels,
    brief_when_empty: s.brief_when_empty,
  };
}

function useSettingsPanel(me: string) {
  const canExternalNotifications = useFeature("external_notifications");
  const canTeams = useFeature("microsoft_teams");
  const canDigest = useFeature("digest");
  const [draft, setDraft] = useState<Draft | null>(null);
  const patch = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const hydrate = useCallback((s: NotificationSettings) => {
    setSettings(s);
    setDraft(toDraft(s));
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pushEndpoint, setPushEndpoint] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await notificationsApi.settings();
      hydrate(s);
      setPushEndpoint(await currentPushEndpoint(me, s.push_key));
    } catch (err: any) {
      setError(
        err?.status === 403 || err?.status === 404
          ? "You do not have access to change notification settings."
          : (err as Error).message || "Could not load notification settings.",
      );
    } finally {
      setLoading(false);
    }
  }, [hydrate, me]);
  useEffect(() => {
    void load();
  }, [load]);
  const timeZones = useMemo(() => getTimeZones(draft?.time_zone ?? "UTC"), [draft?.time_zone]);
  const rawChannels = settings?.channels ?? [];
  const availableChannels = canExternalNotifications
    ? rawChannels.filter((c) => c.id !== "teams" || canTeams)
    : [];
  const pushOffer = availableChannels.find((c) => c.id === "push");
  const chatOffers = canTeams
    ? rawChannels.filter((c): c is typeof c & { id: "teams" } => c.id === "teams")
    : [];
  const notificationSettings = useNotificationSettings({
    me,
    draft,
    setDraft,
    settings,
    setSettings,
    hydrate,
    pushEndpoint,
    setPushEndpoint,
  });
  return {
    canDigest,
    draft,
    patch,
    settings,
    loading,
    error,
    pushEndpoint,
    load,
    timeZones,
    availableChannels,
    pushOffer,
    chatOffers,
    notificationSettings,
  };
}

type SettingsFormProps = {
  settingsPanel: ReturnType<typeof useSettingsPanel>;
  draft: Draft;
  settings: NotificationSettings;
  permDenied: boolean;
};

function SettingsForm({ settingsPanel, draft, settings, permDenied }: SettingsFormProps) {
  const {
    canDigest,
    patch,
    pushEndpoint,
    timeZones,
    availableChannels,
    pushOffer,
    chatOffers,
    notificationSettings,
  } = settingsPanel;
  const {
    toggleMatrix,
    saving,
    saveError,
    handleSave,
    pushBusy,
    handleTogglePush,
    unlinking,
    handleUnlinkChat,
  } = notificationSettings;
  return (
    <form
      onSubmit={(e) => void handleSave(e)}
      className="flex flex-col gap-3.5"
      data-testid="conclave-notification-settings"
    >
      {saveError && (
        <div className="alert-box" role="alert">
          {saveError}
        </div>
      )}

      <DeliveryMatrixCard
        draft={draft}
        settings={settings}
        availableChannels={availableChannels}
        toggleMatrix={toggleMatrix}
      />

      {settings.push_key && pushOffer && (
        <BrowserPushCard
          pushEndpoint={pushEndpoint}
          pushOffer={pushOffer}
          pushBusy={pushBusy}
          handleTogglePush={handleTogglePush}
          permDenied={permDenied}
        />
      )}

      {chatOffers.length > 0 && (
        <ChatAccountsCard chatOffers={chatOffers} unlinking={unlinking} handleUnlinkChat={handleUnlinkChat} />
      )}

      <QuietHoursCard draft={draft} patch={patch} timeZones={timeZones} />

      {canDigest && (
        <MorningBriefCard
          draft={draft}
          patch={patch}
          settings={settings}
          availableChannels={availableChannels}
        />
      )}

      <div className="flex justify-end gap-2">
        <Button type="submit" variant="accent" disabled={saving}>
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          {saving ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </form>
  );
}

export function NotificationSettingsPanel({ me }: { me: string }) {
  const settingsPanel = useSettingsPanel(me);
  const { draft, settings, loading, error, load } = settingsPanel;
  if (loading && !settings) {
    return (
      <div className="empty-card" aria-live="polite">
        <Loader2 size={18} className="animate-spin" />
        <span className="lbl">Loading notification settings…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="alert-box flex flex-wrap items-center justify-between gap-3" role="alert">
        <span>{error}</span>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!settings || !draft) return null;
  const permDenied =
    typeof window !== "undefined" && "Notification" in window && Notification.permission === "denied";
  return (
    <SettingsForm settingsPanel={settingsPanel} draft={draft} settings={settings} permDenied={permDenied} />
  );
}
