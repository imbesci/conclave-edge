import {
  Bell,
  BellOff,
  Check,
  Clock,
  Loader2,
  MessageSquare,
  Sun,
  Unlink,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import {
  CHANNEL_LABELS,
  currentPushEndpoint,
  disableBrowserPush,
  enableBrowserPush,
  notificationsApi,
  pushSupported,
  type NotificationSettings,
  type OutsideChannel,
} from "@/lib/notifications";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

const DAYS: { id: number; short: string; label: string }[] = [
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

function getTimeZones(current: string): string[] {
  let zones: string[];
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] })
      .supportedValuesOf?.("timeZone");
    zones = supported && supported.length > 0 ? supported : FALLBACK_ZONES;
  } catch {
    zones = FALLBACK_ZONES;
  }
  const set = new Set<string>(zones);
  if (current) set.add(current);
  try {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (local) set.add(local);
  } catch {
    /* ignore */
  }
  return Array.from(set).sort();
}

export function NotificationSettingsPanel({ me }: { me: string }) {
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Editable draft state
  const [channelsMap, setChannelsMap] = useState<Record<string, Record<OutsideChannel, boolean>>>({});
  const [timeZone, setTimeZone] = useState("UTC");
  const [quietEnabled, setQuietEnabled] = useState(false);
  const [quietStart, setQuietStart] = useState("19:00");
  const [quietEnd, setQuietEnd] = useState("07:00");
  const [urgentInQuiet, setUrgentInQuiet] = useState(false);
  const [briefEnabled, setBriefEnabled] = useState(false);
  const [briefTime, setBriefTime] = useState("08:00");
  const [briefDays, setBriefDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [briefChannels, setBriefChannels] = useState<OutsideChannel[]>([]);
  const [briefWhenEmpty, setBriefWhenEmpty] = useState<"short" | "none">("short");

  // Browser push state
  const [pushEndpoint, setPushEndpoint] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [unlinking, setUnlinking] = useState<string | null>(null);

  const hydrate = useCallback((s: NotificationSettings) => {
    setSettings(s);
    const map: Record<string, Record<OutsideChannel, boolean>> = {};
    for (const c of s.categories) map[c.id] = { ...c.channels };
    setChannelsMap(map);
    let fallbackTz = "UTC";
    try {
      fallbackTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      /* ignore */
    }
    setTimeZone(s.time_zone || fallbackTz);
    setQuietEnabled(s.quiet_enabled);
    setQuietStart(s.quiet_start);
    setQuietEnd(s.quiet_end);
    setUrgentInQuiet(s.urgent_in_quiet);
    setBriefEnabled(s.brief_enabled);
    setBriefTime(s.brief_time);
    setBriefDays(s.brief_days);
    setBriefChannels(s.brief_channels);
    setBriefWhenEmpty(s.brief_when_empty);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await notificationsApi.settings();
      hydrate(s);
      setPushEndpoint(await currentPushEndpoint(me, s.push_key));
    } catch (err: any) {
      if (err?.status === 403 || err?.status === 404) {
        setError("You do not have access to change notification settings.");
      } else {
        setError((err as Error).message || "Could not load notification settings.");
      }
    } finally {
      setLoading(false);
    }
  }, [hydrate, me]);

  useEffect(() => {
    void load();
  }, [load]);

  const timeZones = useMemo(() => getTimeZones(timeZone), [timeZone]);
  const availableChannels = settings?.channels ?? [];
  const pushOffer = availableChannels.find((c) => c.id === "push");
  const chatOffers = availableChannels.filter(
    (c): c is typeof c & { id: "slack" | "teams" } => c.id === "slack" || c.id === "teams",
  );

  const toggleMatrix = (catId: string, ch: OutsideChannel) => {
    setChannelsMap((prev) => ({
      ...prev,
      [catId]: {
        ...(prev[catId] ?? { push: false, email: false, slack: false, teams: false }),
        [ch]: !prev[catId]?.[ch],
      },
    }));
  };

  const toggleBriefDay = (day: number) => {
    setBriefDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const toggleBriefChannel = (ch: OutsideChannel) => {
    setBriefChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaveError(null);
    if (briefEnabled && briefDays.length === 0) {
      setSaveError("Choose at least one day of the week for the morning brief.");
      return;
    }
    setSaving(true);
    try {
      const updated = await notificationsApi.saveSettings({
        channels: channelsMap,
        time_zone: timeZone,
        quiet_enabled: quietEnabled,
        quiet_start: quietStart,
        quiet_end: quietEnd,
        urgent_in_quiet: urgentInQuiet,
        brief_enabled: briefEnabled,
        brief_time: briefTime,
        brief_days: briefDays,
        brief_channels: briefChannels,
        brief_when_empty: briefWhenEmpty,
      });
      hydrate(updated);
      toast.success("Notification settings saved");
    } catch (err) {
      const msg = (err as Error).message || "Could not save notification settings.";
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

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
        const ep = await enableBrowserPush(me, settings.push_key);
        setPushEndpoint(ep);
        toast.success("Push notifications enabled on this device");
      }
      // Only what this button changed: choices on this page that aren't saved yet stay as they are.
      setSettings(await notificationsApi.settings());
    } catch (err) {
      const msg = (err as Error).message || "Could not update browser push on this device.";
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setPushBusy(false);
    }
  };

  const handleUnlinkChat = async (provider: "slack" | "teams") => {
    const label = CHANNEL_LABELS[provider];
    if (!(await confirmDialog({ title: `Disconnect your ${label} account?`, body: `Conclave will stop sending you messages in ${label}.`, confirm: "Disconnect", danger: true }))) return;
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
      <div className="alert-box" role="alert" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span>{error}</span>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }

  if (!settings) return null;

  const permDenied =
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "denied";

  return (
    <form
      onSubmit={(e) => void handleSave(e)}
      style={{ display: "flex", flexDirection: "column", gap: 14 }}
      data-testid="conclave-notification-settings"
    >
      {saveError && (
        <div className="alert-box" role="alert">
          {saveError}
        </div>
      )}

      {/* Delivery channels matrix */}
      <section className="ntf-card">
        <div className="ntf-card-head">
          <div>
            <h2>Where notifications go</h2>
            <p className="lbl" style={{ margin: "3px 0 0" }}>
              Everything always appears here in Conclave. Choose what should also reach you
              outside the app.
            </p>
          </div>
        </div>

        {availableChannels.length === 0 ? (
          <div className="lbl">
            No outside delivery channels are set up for this workspace yet. Notifications stay
            inside Conclave.
          </div>
        ) : (
          <div className="ntf-matrix-wrap">
            <table className="ntf-matrix">
              <thead>
                <tr>
                  <th>Notification type</th>
                  {availableChannels.map((ch) => (
                    <th key={ch.id}>
                      <div>{CHANNEL_LABELS[ch.id]}</div>
                      {!ch.reachable && (
                        <div className="lbl" style={{ fontWeight: 400, fontSize: 11 }}>
                          Not linked
                        </div>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {settings.categories.map((cat) => (
                  <tr key={cat.id}>
                    <td>{cat.name}</td>
                    {availableChannels.map((ch) => {
                      const checked = Boolean(channelsMap[cat.id]?.[ch.id]);
                      return (
                        <td key={ch.id}>
                          <input
                            type="checkbox"
                            aria-label={`${cat.name} via ${CHANNEL_LABELS[ch.id]}`}
                            checked={checked}
                            onChange={() => toggleMatrix(cat.id, ch.id)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Browser push on this device (hidden when no VAPID key configured) */}
      {settings.push_key && pushOffer && (
        <section className="ntf-card">
          <div className="ntf-card-head">
            <div>
              <h2>Browser push on this device</h2>
              <p className="lbl" style={{ margin: "3px 0 0" }}>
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
              Notifications are blocked for this site in your browser settings. Allow them there
              to turn push on.
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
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
      )}

      {/* Connected Slack / Teams accounts */}
      {chatOffers.length > 0 && (
        <section className="ntf-card">
          <div className="ntf-card-head">
            <div>
              <h2>Connected chat accounts</h2>
              <p className="lbl" style={{ margin: "3px 0 0" }}>
                Direct messages, questions, and approvals in Slack or Microsoft Teams use your
                linked account.
              </p>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {chatOffers.map((ch) => (
              <div key={ch.id} className="ntf-channel-row">
                <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <MessageSquare size={15} className="text-muted-foreground shrink-0" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                      {CHANNEL_LABELS[ch.id]}
                    </div>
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
      )}

      {/* Quiet hours and time zone */}
      <section className="ntf-card">
        <div className="ntf-card-head">
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <Clock size={15} className="text-muted-foreground" />
            <h2>Quiet hours and time zone</h2>
          </div>
        </div>
        <div className="ntf-grid-2">
          <label className="form-field">
            <span className="lbl">Time zone</span>
            <select
              aria-label="Time zone"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
            >
              {timeZones.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </label>
          <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: 6 }}>
            <label className="ntf-check-row">
              <input
                type="checkbox"
                checked={quietEnabled}
                onChange={(e) => setQuietEnabled(e.target.checked)}
              />
              Pause outside notifications during quiet hours
            </label>
          </div>
        </div>

        {quietEnabled && (
          <>
            <div className="ntf-grid-2">
              <label className="form-field">
                <span className="lbl">Quiet hours start</span>
                <input
                  type="time"
                  value={quietStart}
                  onChange={(e) => setQuietStart(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span className="lbl">Quiet hours end</span>
                <input
                  type="time"
                  value={quietEnd}
                  onChange={(e) => setQuietEnd(e.target.value)}
                />
              </label>
            </div>
            <label className="ntf-check-row">
              <input
                type="checkbox"
                checked={urgentInQuiet}
                onChange={(e) => setUrgentInQuiet(e.target.checked)}
              />
              Still deliver urgent alerts during quiet hours
            </label>
          </>
        )}
      </section>

      {/* Morning brief schedule */}
      <section className="ntf-card">
        <div className="ntf-card-head">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <Sun size={15} className="text-muted-foreground" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <h2>Daily morning brief</h2>
              <p className="lbl" style={{ margin: "2px 0 0" }}>
                A summary of approvals waiting for you, alerts, unread mentions, finished work,
                and what is scheduled today.
              </p>
            </div>
          </div>
          {settings.brief_enabled && settings.next_brief_at && (
            <Badge variant="accent">Next: {dateTime(settings.next_brief_at)}</Badge>
          )}
        </div>

        <label className="ntf-check-row">
          <input
            type="checkbox"
            checked={briefEnabled}
            onChange={(e) => setBriefEnabled(e.target.checked)}
          />
          Send me a scheduled morning brief
        </label>

        {briefEnabled && (
          <>
            <div className="ntf-grid-2">
              <label className="form-field">
                <span className="lbl">Local delivery time</span>
                <input
                  type="time"
                  value={briefTime}
                  onChange={(e) => setBriefTime(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span className="lbl">When nothing needs attention</span>
                <select
                  aria-label="When nothing needs attention"
                  value={briefWhenEmpty}
                  onChange={(e) => setBriefWhenEmpty(e.target.value as "short" | "none")}
                >
                  <option value="short">Send a one-line brief</option>
                  <option value="none">Do not send a brief</option>
                </select>
              </label>
            </div>

            <div>
              <div className="lbl" style={{ marginBottom: 6 }}>
                Days of the week
              </div>
              <div className="ntf-days" role="group" aria-label="Morning brief days">
                {DAYS.map((d) => {
                  const on = briefDays.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={cn("ntf-day-btn", on && "on")}
                      aria-pressed={on}
                      aria-label={d.label}
                      onClick={() => toggleBriefDay(d.id)}
                    >
                      {d.short}
                    </button>
                  );
                })}
              </div>
            </div>

            {availableChannels.length > 0 && (
              <div>
                <div className="lbl" style={{ marginBottom: 6 }}>
                  Also send the morning brief via
                </div>
                <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                  {availableChannels.map((ch) => (
                    <label key={ch.id} className="ntf-check-row">
                      <input
                        type="checkbox"
                        checked={briefChannels.includes(ch.id)}
                        onChange={() => toggleBriefChannel(ch.id)}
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

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button type="submit" variant="accent" disabled={saving}>
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
          {saving ? "Saving…" : "Save settings"}
        </Button>
      </div>
    </form>
  );
}
