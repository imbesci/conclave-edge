import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Loader2,
  Mail,
  MessageSquare,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  CHANNEL_LABELS,
  notificationsApi,
  type AdminChannelStatus,
  type AdminNotificationChannels,
  type OutsideChannel,
} from "@/lib/notifications";
import { dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import "./notifications.css";

function ChannelIcon({ channel }: { channel: OutsideChannel }) {
  if (channel === "push") return <Bell size={14} />;
  if (channel === "email") return <Mail size={14} />;
  return <MessageSquare size={14} />;
}

function stateBadge(ch: AdminChannelStatus) {
  if (ch.state === "ready") {
    return (
      <Badge variant="success">
        <CheckCircle2 size={11} />
        Connected
      </Badge>
    );
  }
  if (ch.state === "problem") {
    return (
      <Badge variant="destructive">
        <AlertTriangle size={11} />
        Needs attention
      </Badge>
    );
  }
  return <Badge variant="secondary">Not configured</Badge>;
}

export function AdminChannelsSection() {
  const [data, setData] = useState<AdminNotificationChannels | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await notificationsApi.adminChannels());
    } catch (err) {
      setError((err as Error).message || "Could not load notification channels.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patchChannel = async (
    channel: OutsideChannel,
    patch: { enabled?: boolean; allow_body?: boolean; allow_decisions?: boolean },
  ) => {
    setBusyKey(`ch:${channel}`);
    try {
      const res = await notificationsApi.patchAdminChannel(channel, patch);
      setData((prev) => (prev ? { ...prev, channels: res.channels } : prev));
      toast.success(`Updated ${CHANNEL_LABELS[channel]} channel settings`);
    } catch (err) {
      toast.error((err as Error).message || "Could not update channel settings");
    } finally {
      setBusyKey(null);
    }
  };

  const togglePolicyOutside = async (policyId: string, allowed: boolean) => {
    setBusyKey(`pol:${policyId}`);
    try {
      const res = await notificationsApi.setPolicyOutside(policyId, allowed);
      setData((prev) =>
        prev
          ? {
              ...prev,
              policies: prev.policies.map((p) =>
                p.policy_id === policyId
                  ? { ...p, decide_outside_app: res.decide_outside_app }
                  : p,
              ),
            }
          : prev,
      );
      toast.success(
        allowed
          ? "Approvals under this rule may be decided in Slack or Teams"
          : "Approvals under this rule must be decided in Conclave",
      );
    } catch (err) {
      toast.error((err as Error).message || "Could not update policy setting");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section
      className="ntf-card"
      data-testid="conclave-admin-channels"
      style={{ marginBottom: 4 }}
    >
      <div className="ntf-card-head">
        <div>
          <h2>Notification delivery channels</h2>
          <p className="lbl" style={{ margin: "3px 0 0" }}>
            Connection state and firm-wide controls for push, email, Slack, and Microsoft Teams.
            Message text stays inside Conclave unless allowed here and unrestricted.
          </p>
        </div>
        <Button size="sm" variant="ghost" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={12} className={loading ? "animate-spin" : undefined} />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="alert-box" role="alert">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Loader2 size={13} className="animate-spin" /> Loading channel status…
        </div>
      ) : data ? (
        <>
          <div className="ntf-admin-grid">
            {data.channels.map((ch) => {
              const busy = busyKey === `ch:${ch.channel}`;
              const isChat = ch.channel === "slack" || ch.channel === "teams";
              return (
                <article key={ch.channel} className="ntf-admin-card">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontWeight: 600, fontSize: 13.5 }}>
                      <ChannelIcon channel={ch.channel} />
                      {CHANNEL_LABELS[ch.channel]}
                    </span>
                    {stateBadge(ch)}
                  </div>

                  <div className="lbl" style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    {ch.workspace_name && (
                      <span>
                        Workspace: <strong>{ch.workspace_name}</strong>
                        {ch.bot_name ? ` (${ch.bot_name})` : ""}
                      </span>
                    )}
                    {isChat && <span>Linked people: {ch.linked_people}</span>}
                    {ch.last_sent_at && <span>Last sent: {dateTime(ch.last_sent_at)}</span>}
                    {(ch.retrying > 0 || ch.failed > 0) && (
                      <span style={{ color: "var(--alert-ink)" }}>
                        Last 24h: {ch.retrying} retrying · {ch.failed} failed
                      </span>
                    )}
                    {ch.detail && (
                      <span style={{ color: "var(--alert-ink)" }}>{ch.detail}</span>
                    )}
                  </div>

                  <div className="ntf-admin-toggles">
                    <label className="ntf-check-row">
                      <input
                        type="checkbox"
                        checked={ch.enabled}
                        disabled={!data.can_edit || busy}
                        onChange={(e) =>
                          void patchChannel(ch.channel, { enabled: e.target.checked })
                        }
                      />
                      Enabled for the firm
                    </label>
                    <label className="ntf-check-row">
                      <input
                        type="checkbox"
                        checked={ch.allow_body}
                        disabled={!data.can_edit || busy}
                        onChange={(e) =>
                          void patchChannel(ch.channel, { allow_body: e.target.checked })
                        }
                      />
                      Allow unrestricted message text
                    </label>
                    {isChat && (
                      <label className="ntf-check-row">
                        <input
                          type="checkbox"
                          checked={ch.allow_decisions}
                          disabled={!data.can_edit || busy}
                          onChange={(e) =>
                            void patchChannel(ch.channel, { allow_decisions: e.target.checked })
                          }
                        />
                        Allow approve/decline buttons
                      </label>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {data.policies.length > 0 && (
            <div style={{ marginTop: 4 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                Approval rules allowed outside the app
              </div>
              <p className="lbl" style={{ margin: "0 0 8px" }}>
                Approve and decline buttons in Slack or Teams only appear when both the channel
                above and the matching approval rule allow it.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {data.policies.map((pol) => {
                  const busy = busyKey === `pol:${pol.policy_id}`;
                  return (
                    <div key={pol.policy_id} className="ntf-channel-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 500 }}>{pol.name}</div>
                        <div className="lbl">
                          {pol.owner_tier} rule · {pol.tool_pattern}
                        </div>
                      </div>
                      <label className="ntf-check-row">
                        <input
                          type="checkbox"
                          checked={pol.decide_outside_app}
                          disabled={!pol.can_edit || busy}
                          onChange={(e) =>
                            void togglePolicyOutside(pol.policy_id, e.target.checked)
                          }
                        />
                        Allow in Slack &amp; Teams
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
