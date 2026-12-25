/** Notifications, room read state, morning brief, browser push, chat linking, and live badges. */

import { bearerToken, req, signedInAs } from "./api";
import { parseRoute, type AppRoute } from "./router";

export type NotificationSeverity = "info" | "action" | "alert";
export type OutsideChannel = "push" | "email" | "slack" | "teams";

export type NotificationItem = {
  notification_id: string;
  kind: string;
  category: string;
  severity: NotificationSeverity;
  title: string;
  body: string;
  link: string;
  count: number;
  settled: string;
  space_id: string | null;
  space_name: string | null;
  created_at: string;
  updated_at: string;
  read: boolean;
};

export type NotificationsPage = {
  items: NotificationItem[];
  next: string | null;
};

export type RoomUnread = {
  space_id: string;
  muted: boolean;
  marked_unread: boolean;
  last_read_at: string;
  unread: number;
  mentions: number;
};

export type UnreadSummary = {
  rooms: RoomUnread[];
  notifications: number;
  cap: number;
};

export type NotificationCategoryPref = {
  id: string;
  name: string;
  channels: Record<OutsideChannel, boolean>;
};

export type NotificationChannelOffer = {
  id: OutsideChannel;
  reachable: boolean;
  account: string;
  bot_name: string;
};

export type NotificationSettings = {
  categories: NotificationCategoryPref[];
  channels: NotificationChannelOffer[];
  push_key: string | null;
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
  next_brief_at: string | null;
};

export type NotificationSettingsPatch = {
  channels?: Record<string, Partial<Record<OutsideChannel, boolean>>>;
  time_zone?: string;
  only_if_unset?: boolean;
  quiet_enabled?: boolean;
  quiet_start?: string;
  quiet_end?: string;
  urgent_in_quiet?: boolean;
  brief_enabled?: boolean;
  brief_time?: string;
  brief_days?: number[];
  brief_channels?: OutsideChannel[];
  brief_when_empty?: "short" | "none";
};

export type BriefLine = {
  text: string;
  safe: string;
  link: string;
  at: string | null;
};

export type BriefSection = {
  id: string;
  title: string;
  total: number;
  lines: BriefLine[];
};

export type MorningBrief = {
  date: string;
  since: string;
  headline: string;
  sections: BriefSection[];
};

export type ChatLinkPreview = {
  provider: "slack" | "teams";
  external_name: string;
  workspace_name: string;
};

export type ChatLinkConfirm = {
  provider: "slack" | "teams";
  code: string;
  expires_at: string;
};

export type AdminChannelStatus = {
  channel: OutsideChannel;
  state: "ready" | "off" | "problem";
  detail: string;
  enabled: boolean;
  allow_body: boolean;
  allow_decisions: boolean;
  workspace_name: string;
  bot_name: string;
  linked_people: number;
  retrying: number;
  failed: number;
  last_sent_at: string | null;
};

export type AdminPolicyOutside = {
  policy_id: string;
  name: string;
  owner_tier: "platform" | "compliance" | "division";
  division_id: string | null;
  tool_pattern: string;
  decide_outside_app: boolean;
  can_edit: boolean;
};

export type AdminNotificationChannels = {
  channels: AdminChannelStatus[];
  can_edit: boolean;
  policies: AdminPolicyOutside[];
};

export const CHANNEL_LABELS: Record<OutsideChannel, string> = {
  push: "Browser push",
  email: "Email",
  slack: "Slack",
  teams: "Microsoft Teams",
};

export function formatBadgeCount(n: number, cap = 100): string {
  if (n >= cap) return `${cap - 1}+`;
  return String(n);
}

export function parseNotificationLink(link: string): AppRoute {
  if (!link || !link.startsWith("/") || link.startsWith("//")) {
    return { view: "notifications", tab: "list" };
  }
  const url = new URL(link, "https://conclave.local");
  return parseRoute(url.pathname, url.search, url.hash);
}

export const notificationsApi = {
  list: (opts?: { unread?: boolean; category?: string; before?: string; limit?: number }) => {
    const q = new URLSearchParams();
    if (opts?.unread) q.set("unread", "true");
    if (opts?.category) q.set("category", opts.category);
    if (opts?.before) q.set("before", opts.before);
    if (opts?.limit) q.set("limit", String(opts.limit));
    const qs = q.toString();
    return req<NotificationsPage>("GET", `/api/notifications${qs ? `?${qs}` : ""}`);
  },
  mark: (body: {
    ids?: string[];
    all?: boolean;
    action?: "read" | "unread" | "clear";
    approval_id?: string;
    link?: string;
  }) => req<{ changed: number }>("POST", "/api/notifications/mark", body),
  unread: () => req<UnreadSummary>("GET", "/api/unread"),
  setRoomReadState: (
    spaceId: string,
    body: {
      message_id?: string;
      thread_root_id?: string;
      unread?: boolean;
      muted?: boolean;
    },
  ) => req<RoomUnread>("POST", `/api/spaces/${encodeURIComponent(spaceId)}/read-state`, body),
  settings: () => req<NotificationSettings>("GET", "/api/notification-settings"),
  saveSettings: (patch: NotificationSettingsPatch) =>
    req<NotificationSettings>("PUT", "/api/notification-settings", patch),
  addPush: (body: { endpoint: string; p256dh: string; auth: string; device?: string }) =>
    req<{ subscription_id: string }>("POST", "/api/push-subscriptions", body),
  removePush: (endpoint: string) =>
    req<{ removed: number }>("POST", "/api/push-subscriptions/remove", { endpoint }),
  brief: () => req<MorningBrief>("GET", "/api/morning-brief"),
  previewChatLink: (token: string) =>
    req<ChatLinkPreview>("POST", "/api/chat-accounts/link", { token }),
  confirmChatLink: (token: string) =>
    req<ChatLinkConfirm>("POST", "/api/chat-accounts/confirm", { token }),
  unlinkChat: (provider: "slack" | "teams") =>
    req<{ unlinked: boolean }>("POST", `/api/chat-accounts/${provider}/unlink`, {}),
  adminChannels: () => req<AdminNotificationChannels>("GET", "/api/notification-channels"),
  patchAdminChannel: (
    channel: OutsideChannel,
    patch: { enabled?: boolean; allow_body?: boolean; allow_decisions?: boolean },
  ) =>
    req<{ channels: AdminChannelStatus[] }>(
      "PATCH",
      `/api/notification-channels/${channel}`,
      patch,
    ),
  setPolicyOutside: (policyId: string, allowed: boolean) =>
    req<{ policy_id: string; decide_outside_app: boolean }>(
      "PUT",
      `/api/approval-policies/${encodeURIComponent(policyId)}/outside`,
      { allowed },
    ),
  approvalDetail: (approvalId: string) =>
    req<{
      approval_id: string;
      status: string;
      tool: string;
      approver: string;
      summary: Record<string, any>;
      stages?: { role: string; status?: string; decided_by?: string | null; reason?: string | null }[];
      decision_reason?: string | null;
    }>("GET", `/api/approvals/${encodeURIComponent(approvalId)}`),
};

// ------------------------------------------------------------------ live per-person WebSocket

export type MeLiveUpdate = {
  type?: "changed";
  what?: string[];
  unread?: UnreadSummary;
  features?: Record<string, boolean>;
  reconnected?: boolean;
  closedCode?: number;
};

export type MeLiveHandle = {
  close: () => void;
  reconnect: () => void;
};

export function liveMe(onUpdate: (u: MeLiveUpdate) => void): MeLiveHandle {
  let ws: WebSocket | undefined;
  let stopped = false;
  let retry: number | undefined;
  let openedOnce = false;
  let backoffMs = 1500;

  const open = () => {
    window.clearTimeout(retry);
    retry = undefined;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const tok = bearerToken();
    const sock = tok
      ? new WebSocket(`${proto}://${location.host}/api/me/live`, [
          "conclave-v1",
          `conclave-bearer.${tok}`,
        ])
      : (() => {
          const who = signedInAs();
          return new WebSocket(
            `${proto}://${location.host}/api/me/live${who ? `?as=${encodeURIComponent(who)}` : ""}`,
          );
        })();
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      backoffMs = 1500;
      if (openedOnce) onUpdate({ reconnected: true });
      openedOnce = true;
    };
    sock.onmessage = (e) => {
      if (ws !== sock) return;
      try {
        onUpdate(JSON.parse(e.data) as MeLiveUpdate);
      } catch {
        /* ignore malformed frame */
      }
    };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      if (e.code === 4401 || e.code === 4403 || e.code === 4404) {
        if (!stopped) onUpdate({ closedCode: e.code });
        return;
      }
      if (!stopped) {
        const wait = backoffMs;
        backoffMs = Math.min(backoffMs * 2, 15_000);
        retry = window.setTimeout(open, wait);
      }
    };
  };

  open();
  return {
    close: () => {
      stopped = true;
      window.clearTimeout(retry);
      ws?.close();
    },
    reconnect: () => {
      if (stopped) return;
      window.clearTimeout(retry);
      const prev = ws;
      ws = undefined;
      try {
        prev?.close();
      } catch {
        /* ignore */
      }
      open();
    },
  };
}

// ------------------------------------------------------------------ browser Web Push helpers

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const pad = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob((base64Url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** Who turned push on in this browser. A browser holds one subscription, whoever is signed in. */
const PUSH_OWNER_KEY = "conclave_push_owner";

function pushOwner(): string | null {
  try {
    return localStorage.getItem(PUSH_OWNER_KEY);
  } catch {
    return null;
  }
}

function setPushOwner(principalId: string | null): void {
  try {
    if (principalId) localStorage.setItem(PUSH_OWNER_KEY, principalId);
    else localStorage.removeItem(PUSH_OWNER_KEY);
  } catch {
    /* storage may be off; the subscription itself still works */
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    return (await reg?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

/** The subscription was made for another server key: every push to it would be refused. */
function madeForAnotherKey(sub: PushSubscription, vapidPublicKey: string): boolean {
  const key = sub.options?.applicationServerKey;
  return Boolean(key) && arrayBufferToBase64Url(key) !== vapidPublicKey.replace(/=+$/, "");
}

/** The address push goes to on this device, or null when push is off. After the server's key changed, the device is
 * signed up again without asking, because the person already allowed it. */
export async function currentPushEndpoint(me: string, vapidPublicKey: string | null): Promise<string | null> {
  const sub = await currentSubscription();
  if (!sub) return null;
  if (!vapidPublicKey || !madeForAnotherKey(sub, vapidPublicKey)) return sub.endpoint;
  if (Notification.permission !== "granted") return null;
  return enableBrowserPush(me, vapidPublicKey).catch(() => null);
}

/** Push belongs to the person who turned it on. When somebody else signs in here, this browser stops receiving it: the
 * address stops working, so the server drops it the next time it tries. */
export async function dropPushOfOthers(me: string): Promise<void> {
  const owner = pushOwner();
  if (!owner || owner === me) return;
  const sub = await currentSubscription();
  await sub?.unsubscribe().catch(() => false);
  setPushOwner(null);
}

export async function enableBrowserPush(me: string, vapidPublicKey: string): Promise<string> {
  if (!pushSupported()) {
    throw new Error("This browser does not support push notifications.");
  }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") {
    throw new Error(
      perm === "denied"
        ? "Notifications are blocked for this site in your browser settings."
        : "Browser notification permission was dismissed.",
    );
  }
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && madeForAnotherKey(sub, vapidPublicKey)) {
    await notificationsApi.removePush(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(vapidPublicKey) as BufferSource,
    });
  }
  const p256dh = arrayBufferToBase64Url(sub.getKey("p256dh"));
  const auth = arrayBufferToBase64Url(sub.getKey("auth"));
  const ua = navigator.userAgent;
  const device = ua.includes("Edg")
    ? "Edge"
    : ua.includes("Chrome")
      ? "Chrome"
      : ua.includes("Firefox")
        ? "Firefox"
        : ua.includes("Safari")
          ? "Safari"
          : "Browser";
  await notificationsApi.addPush({ endpoint: sub.endpoint, p256dh, auth, device });
  setPushOwner(me);
  return sub.endpoint;
}

export async function disableBrowserPush(): Promise<void> {
  const sub = await currentSubscription();
  setPushOwner(null);
  if (!sub) return;
  await notificationsApi.removePush(sub.endpoint).catch(() => undefined);
  await sub.unsubscribe();
}
