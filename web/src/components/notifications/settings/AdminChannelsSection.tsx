import { AlertTriangle, Bell, CheckCircle2, Loader2, Mail, MessageSquare, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { CHANNEL_LABELS, notificationsApi } from "@/lib/notifications/notifications-api";
import {
  type AdminChannelStatus,
  type AdminNotificationChannels,
  type OutsideChannel,
} from "@/lib/notifications/notification-types";
import { dateTime } from "@/lib/format/times";
import { humanToolName } from "@/lib/format/tools";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";

const CHECK_CLS = "flex cursor-pointer items-center gap-2 text-[13px] text-[var(--text)]";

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

type ChannelSettingsProps = {
  data: AdminNotificationChannels | null;
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
  busyKey: string | null;
  patchChannel: (
    channel: OutsideChannel,
    patch: { enabled?: boolean; allow_body?: boolean; allow_decisions?: boolean },
  ) => Promise<void>;
  togglePolicyOutside: (policyId: string, allowed: boolean) => Promise<void>;
};

type ChannelSettingsFormProps = {
  data: AdminNotificationChannels;
  busyKey: string | null;
  patchChannel: (
    channel: OutsideChannel,
    patch: { enabled?: boolean; allow_body?: boolean; allow_decisions?: boolean },
  ) => Promise<void>;
  togglePolicyOutside: (policyId: string, allowed: boolean) => Promise<void>;
};

type ChannelMatrixFormProps = {
  data: AdminNotificationChannels;
  busyKey: string | null;
  patchChannel: (
    channel: OutsideChannel,
    patch: { enabled?: boolean; allow_body?: boolean; allow_decisions?: boolean },
  ) => Promise<void>;
};

function ChannelMatrixForm({ data, busyKey, patchChannel }: ChannelMatrixFormProps) {
  return (
    <div className="grid grid-cols-2 gap-2.5 max-[680px]:grid-cols-1">
      {data.channels.map((ch) => {
        const busy = busyKey === `ch:${ch.channel}`;
        const isChat = ch.channel === "teams";
        return (
          <article
            key={ch.channel}
            className="flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3.5 py-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-[7px] text-[13.5px] font-semibold">
                <ChannelIcon channel={ch.channel} />
                {CHANNEL_LABELS[ch.channel]}
              </span>
              {stateBadge(ch)}
            </div>

            <div className="lbl flex flex-col gap-0.5">
              {ch.workspace_name && (
                <span>
                  Workspace: <strong>{ch.workspace_name}</strong>
                  {ch.bot_name ? ` (${ch.bot_name})` : ""}
                </span>
              )}
              {isChat && <span>Linked people: {ch.linked_people}</span>}
              {ch.last_sent_at && <span>Last sent: {dateTime(ch.last_sent_at)}</span>}
              {(ch.retrying > 0 || ch.failed > 0) && (
                <span className="text-[var(--alert-ink)]">
                  Last 24h: {ch.retrying} retrying · {ch.failed} failed
                </span>
              )}
              {ch.detail && <span className="text-[var(--alert-ink)]">{ch.detail}</span>}
            </div>

            <div className="flex flex-col gap-1.5 border-t border-[var(--line)] pt-1.5">
              <label className={CHECK_CLS}>
                <input
                  type="checkbox"
                  checked={ch.enabled}
                  disabled={!data.can_edit || busy}
                  onChange={(e) => void patchChannel(ch.channel, { enabled: e.target.checked })}
                />
                Enabled for the firm
              </label>
              <label className={CHECK_CLS}>
                <input
                  type="checkbox"
                  checked={ch.allow_body}
                  disabled={!data.can_edit || busy}
                  onChange={(e) => void patchChannel(ch.channel, { allow_body: e.target.checked })}
                />
                Allow unrestricted message text
              </label>
              {isChat && (
                <label className={CHECK_CLS}>
                  <input
                    type="checkbox"
                    checked={ch.allow_decisions}
                    disabled={!data.can_edit || busy}
                    onChange={(e) => void patchChannel(ch.channel, { allow_decisions: e.target.checked })}
                  />
                  Allow approve/decline buttons
                </label>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function ChannelSettingsForm({ data, busyKey, patchChannel, togglePolicyOutside }: ChannelSettingsFormProps) {
  return (
    <>
      <ChannelMatrixForm data={data} busyKey={busyKey} patchChannel={patchChannel} />

      {data.policies.length > 0 && (
        <div className="mt-1">
          <div className="mb-1.5 text-[13px] font-semibold">Approval rules allowed outside the app</div>
          <p className="lbl mt-0 mb-2">
            Approve and decline buttons in Teams only appear when both the channel above and the matching
            approval rule allow it.
          </p>
          <div className="flex flex-col gap-1.5">
            {data.policies.map((pol) => {
              const busy = busyKey === `pol:${pol.policy_id}`;
              return (
                <div
                  key={pol.policy_id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium">{pol.name}</div>
                    <div className="lbl">
                      {pol.owner_tier} rule · {humanToolName(pol.tool_pattern)}
                    </div>
                  </div>
                  <label className={CHECK_CLS}>
                    <input
                      type="checkbox"
                      checked={pol.decide_outside_app}
                      disabled={!pol.can_edit || busy}
                      onChange={(e) => void togglePolicyOutside(pol.policy_id, e.target.checked)}
                    />
                    Allow in Teams
                  </label>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

function ChannelSettings({
  data,
  loading,
  error,
  load,
  busyKey,
  patchChannel,
  togglePolicyOutside,
}: ChannelSettingsProps) {
  return (
    <section
      className="mb-1 flex min-w-0 max-w-full flex-col gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[18px] py-4 max-[540px]:px-3 max-[540px]:py-[13px]"
      data-testid="conclave-admin-channels"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div>
          <h2 className="m-0 text-[14.5px] font-semibold">Notification delivery channels</h2>
          <p className="lbl mt-[3px] mb-0">
            Connection state and firm-wide controls for push, email, and Microsoft Teams. Message text stays
            inside Conclave unless allowed here and unrestricted.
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
        <div className="lbl flex items-center gap-1.5">
          <Loader2 size={13} className="animate-spin" /> Loading channel status…
        </div>
      ) : data ? (
        <ChannelSettingsForm
          data={data}
          busyKey={busyKey}
          patchChannel={patchChannel}
          togglePolicyOutside={togglePolicyOutside}
        />
      ) : null}
    </section>
  );
}

export function AdminChannelsSection() {
  const [data, setData] = useState<AdminNotificationChannels | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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
  const [busyKey, setBusyKey] = useState<string | null>(null);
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
                p.policy_id === policyId ? { ...p, decide_outside_app: res.decide_outside_app } : p,
              ),
            }
          : prev,
      );
      toast.success(
        allowed
          ? "Approvals under this rule may be decided in Teams"
          : "Approvals under this rule must be decided in Conclave",
      );
    } catch (err) {
      toast.error((err as Error).message || "Could not update policy setting");
    } finally {
      setBusyKey(null);
    }
  };
  return (
    <ChannelSettings
      data={data}
      loading={loading}
      error={error}
      load={load}
      busyKey={busyKey}
      patchChannel={patchChannel}
      togglePolicyOutside={togglePolicyOutside}
    />
  );
}
