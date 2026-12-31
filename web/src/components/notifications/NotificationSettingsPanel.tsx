import { Bell, BellOff, Check, Clock, Loader2, MessageSquare, Sun, Unlink } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import { useFeature } from "@/lib/feature-flags";
import {
  CHANNEL_LABELS,
  currentPushEndpoint,
  disableBrowserPush,
  enableBrowserPush,
  type NotificationChannelOffer,
  notificationsApi,
  pushSupported,
  type NotificationSettings,
  type OutsideChannel,
} from "@/lib/notifications";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

const DAYS = [
  { id: 1, short: "Mon", label: "Monday" },
  { id: 2, short: "Tue", label: "Tuesday" },
  { id: 3, short: "Wed", label: "Wednesday" },
  { id: 4, short: "Thu", label: "Thursday" },
  { id: 5, short: "Fri", label: "Friday" },
  { id: 6, short: "Sat", label: "Saturday" },
  { id: 7, short: "Sun", label: "Sunday" },
];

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

const CARD_CLS =
  "flex min-w-0 max-w-full flex-col gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[18px] py-4 max-[540px]:px-3 max-[540px]:py-[13px]";
const CARD_HEAD_CLS =
  "flex flex-wrap items-start justify-between gap-2.5 [&_h2]:m-0 [&_h2]:text-[14.5px] [&_h2]:font-semibold";
const GRID2_CLS =
  "grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-3 [&_select]:min-w-0 [&_select]:max-w-full [&_input]:min-w-0 [&_input]:max-w-full";
const CHECK_ROW_CLS = "flex cursor-pointer items-center gap-2 text-[13px] text-[var(--text)]";

type Draft = {
  channels: Record<string, Record<OutsideChannel, boolean>>;
  time_zone: string;
  quiet_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
  urgent_in_quiet: boolean;
  brief_enabled: boolean;
  brief_time: string;
  brief_days: number[];
  brief_channels: OutsideChannel[];
  brief_when_empty: "short" | "none";
};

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

function useNotificationSettings({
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

type DeliveryMatrixCardProps = {
  draft: Draft;
  settings: NotificationSettings;
  availableChannels: NotificationChannelOffer[];
  toggleMatrix: (catId: string, ch: OutsideChannel) => void;
};

function DeliveryMatrixCard({ draft, settings, availableChannels, toggleMatrix }: DeliveryMatrixCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div>
          <h2>Where notifications go</h2>
          <p className="lbl mt-[3px] mb-0">
            Everything always appears here in Conclave. Choose what should also reach you outside the app.
          </p>
        </div>
      </div>

      {availableChannels.length === 0 ? (
        <div className="lbl">
          No outside delivery channels are set up for this workspace yet. Notifications stay inside Conclave.
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-[13px] [&_th]:border-b [&_th]:border-[var(--line)] [&_th]:px-2.5 [&_th]:py-[9px] [&_th]:text-left [&_th]:text-[12px] [&_th]:font-semibold [&_th]:text-[var(--muted-text)] [&_td]:border-b [&_td]:border-[var(--line)] [&_td]:px-2.5 [&_td]:py-[9px] [&_td]:text-left [&_tr:last-child_td]:border-b-0 [&_th:not(:first-child)]:w-[110px] [&_th:not(:first-child)]:text-center [&_td:not(:first-child)]:w-[110px] [&_td:not(:first-child)]:text-center max-[540px]:[&_th]:px-1.5 max-[540px]:[&_th]:py-2 max-[540px]:[&_td]:px-1.5 max-[540px]:[&_td]:py-2 max-[540px]:[&_th:not(:first-child)]:w-[52px] max-[540px]:[&_th:not(:first-child)]:px-1 max-[540px]:[&_th:not(:first-child)]:text-[11px] max-[540px]:[&_td:not(:first-child)]:w-[52px] max-[540px]:[&_td:not(:first-child)]:px-1 max-[540px]:[&_td:not(:first-child)]:text-[11px]">
            <thead>
              <tr>
                <th>Notification type</th>
                {availableChannels.map((ch) => (
                  <th key={ch.id}>
                    <div>{CHANNEL_LABELS[ch.id]}</div>
                    {!ch.reachable && <div className="lbl text-[11px] font-normal">Not linked</div>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {settings.categories.map((cat) => (
                <tr key={cat.id}>
                  <td>{cat.name}</td>
                  {availableChannels.map((ch) => (
                    <td key={ch.id}>
                      <input
                        type="checkbox"
                        aria-label={`${cat.name} via ${CHANNEL_LABELS[ch.id]}`}
                        checked={Boolean(draft.channels[cat.id]?.[ch.id])}
                        onChange={() => toggleMatrix(cat.id, ch.id)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type BrowserPushCardProps = {
  pushEndpoint: string | null;
  pushOffer: NotificationChannelOffer;
  pushBusy: boolean;
  handleTogglePush: () => Promise<void>;
  permDenied: boolean;
};

function BrowserPushCard({
  pushEndpoint,
  pushOffer,
  pushBusy,
  handleTogglePush,
  permDenied,
}: BrowserPushCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div>
          <h2>Browser push on this device</h2>
          <p className="lbl mt-[3px] mb-0">
            Receive alerts and approval requests even when this tab is closed.
          </p>
        </div>
        <Badge variant={pushEndpoint ? "success" : "secondary"}>
          {pushEndpoint ? "Enabled on this device" : "Off on this device"}
        </Badge>
      </div>
      {!pushSupported() ? (
        <div className="lbl">This browser does not support web push notifications.</div>
      ) : permDenied ? (
        <div className="lbl">
          Notifications are blocked for this site in your browser settings. Allow them there to turn push on.
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant={pushEndpoint ? "outline" : "accent"}
            size="sm"
            disabled={pushBusy}
            onClick={() => void handleTogglePush()}
          >
            {pushBusy ? (
              <Loader2 size={13} className="animate-spin" />
            ) : pushEndpoint ? (
              <BellOff size={13} />
            ) : (
              <Bell size={13} />
            )}
            {pushEndpoint ? "Turn off on this device" : "Enable push on this device"}
          </Button>
          {pushOffer.reachable && !pushEndpoint && (
            <span className="lbl">Push is already enabled on another device of yours.</span>
          )}
        </div>
      )}
    </section>
  );
}

type ChatAccountsCardProps = {
  chatOffers: (NotificationChannelOffer & { id: "teams" })[];
  unlinking: string | null;
  handleUnlinkChat: (provider: "teams") => Promise<void>;
};

function ChatAccountsCard({ chatOffers, unlinking, handleUnlinkChat }: ChatAccountsCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div>
          <h2>Connected chat accounts</h2>
          <p className="lbl mt-[3px] mb-0">
            Direct messages, questions, and approvals in Microsoft Teams use your linked account.
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {chatOffers.map((ch) => (
          <div
            key={ch.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <MessageSquare size={15} className="text-muted-foreground shrink-0" />
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold">{CHANNEL_LABELS[ch.id]}</div>
                <div className="lbl">
                  {ch.reachable
                    ? `Connected as ${ch.account || "your account"}`
                    : `Not connected — send a direct message to ${ch.bot_name || "Conclave"} in ${CHANNEL_LABELS[ch.id]} to link your account.`}
                </div>
              </div>
            </div>
            {ch.reachable ? (
              <Button
                size="sm"
                variant="outline"
                disabled={unlinking === ch.id}
                onClick={() => void handleUnlinkChat(ch.id)}
              >
                <Unlink size={12} />
                Disconnect
              </Button>
            ) : (
              <Badge variant="secondary">Not connected</Badge>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

type QuietHoursCardProps = {
  draft: Draft;
  patch: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  timeZones: string[];
};

function QuietHoursCard({ draft, patch, timeZones }: QuietHoursCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div className="flex items-center gap-[7px]">
          <Clock size={15} className="text-muted-foreground" />
          <h2>Quiet hours and time zone</h2>
        </div>
      </div>
      <div className={GRID2_CLS}>
        <label className="form-field">
          <span className="lbl">Time zone</span>
          <select
            aria-label="Time zone"
            value={draft.time_zone}
            onChange={(e) => patch("time_zone", e.target.value)}
          >
            {timeZones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end pb-1.5">
          <label className={CHECK_ROW_CLS}>
            <input
              type="checkbox"
              checked={draft.quiet_enabled}
              onChange={(e) => patch("quiet_enabled", e.target.checked)}
            />
            Pause outside notifications during quiet hours
          </label>
        </div>
      </div>

      {draft.quiet_enabled && (
        <>
          <div className={GRID2_CLS}>
            <label className="form-field">
              <span className="lbl">Quiet hours start</span>
              <input
                type="time"
                value={draft.quiet_start}
                onChange={(e) => patch("quiet_start", e.target.value)}
              />
            </label>
            <label className="form-field">
              <span className="lbl">Quiet hours end</span>
              <input
                type="time"
                value={draft.quiet_end}
                onChange={(e) => patch("quiet_end", e.target.value)}
              />
            </label>
          </div>
          <label className={CHECK_ROW_CLS}>
            <input
              type="checkbox"
              checked={draft.urgent_in_quiet}
              onChange={(e) => patch("urgent_in_quiet", e.target.checked)}
            />
            Still deliver urgent alerts during quiet hours
          </label>
        </>
      )}
    </section>
  );
}

type MorningBriefCardProps = {
  draft: Draft;
  patch: <K extends keyof Draft>(key: K, value: Draft[K]) => void;
  settings: NotificationSettings;
  availableChannels: NotificationChannelOffer[];
};

function MorningBriefCard({ draft, patch, settings, availableChannels }: MorningBriefCardProps) {
  return (
    <section className={CARD_CLS}>
      <div className={CARD_HEAD_CLS}>
        <div className="flex items-start gap-2">
          <Sun size={15} className="mt-0.5 shrink-0 text-muted-foreground" />
          <div>
            <h2>Daily morning brief</h2>
            <p className="lbl mt-0.5 mb-0">
              A summary of approvals waiting for you, alerts, unread mentions, finished work, and what is
              scheduled today.
            </p>
          </div>
        </div>
        {settings.brief_enabled && settings.next_brief_at && (
          <Badge variant="accent">Next: {dateTime(settings.next_brief_at)}</Badge>
        )}
      </div>

      <label className={CHECK_ROW_CLS}>
        <input
          type="checkbox"
          checked={draft.brief_enabled}
          onChange={(e) => patch("brief_enabled", e.target.checked)}
        />
        Send me a scheduled morning brief
      </label>

      {draft.brief_enabled && (
        <>
          <div className={GRID2_CLS}>
            <label className="form-field">
              <span className="lbl">Local delivery time</span>
              <input
                type="time"
                value={draft.brief_time}
                onChange={(e) => patch("brief_time", e.target.value)}
              />
            </label>
            <label className="form-field">
              <span className="lbl">When nothing needs attention</span>
              <select
                aria-label="When nothing needs attention"
                value={draft.brief_when_empty}
                onChange={(e) => patch("brief_when_empty", e.target.value as "short" | "none")}
              >
                <option value="short">Send a one-line brief</option>
                <option value="none">Do not send a brief</option>
              </select>
            </label>
          </div>

          <div>
            <div className="lbl mb-1.5">Days of the week</div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Morning brief days">
              {DAYS.map((d) => {
                const on = draft.brief_days.includes(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={cn(
                      "h-[30px] min-w-[40px] cursor-pointer rounded-[7px] border px-2 text-[12px] font-medium",
                      on
                        ? "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--accent-ink)]"
                        : "border-[var(--line)] bg-[var(--card)] text-[var(--muted-text)]",
                    )}
                    aria-pressed={on}
                    aria-label={d.label}
                    onClick={() =>
                      patch(
                        "brief_days",
                        on
                          ? draft.brief_days.filter((x) => x !== d.id)
                          : [...draft.brief_days, d.id].sort((a, b) => a - b),
                      )
                    }
                  >
                    {d.short}
                  </button>
                );
              })}
            </div>
          </div>

          {availableChannels.length > 0 && (
            <div>
              <div className="lbl mb-1.5">Also send the morning brief via</div>
              <div className="flex flex-wrap gap-3.5">
                {availableChannels.map((ch) => (
                  <label key={ch.id} className={CHECK_ROW_CLS}>
                    <input
                      type="checkbox"
                      checked={draft.brief_channels.includes(ch.id)}
                      onChange={() =>
                        patch(
                          "brief_channels",
                          draft.brief_channels.includes(ch.id)
                            ? draft.brief_channels.filter((c) => c !== ch.id)
                            : [...draft.brief_channels, ch.id],
                        )
                      }
                    />
                    {CHANNEL_LABELS[ch.id]}
                    {!ch.reachable && <span className="lbl">(not linked)</span>}
                  </label>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function NotificationSettingsPanel({ me }: { me: string }) {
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
  const {
    toggleMatrix,
    saving,
    saveError,
    handleSave,
    pushBusy,
    handleTogglePush,
    unlinking,
    handleUnlinkChat,
  } = useNotificationSettings({
    me,
    draft,
    setDraft,
    settings,
    setSettings,
    hydrate,
    pushEndpoint,
    setPushEndpoint,
  });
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
