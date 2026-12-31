import { req, qs, enc } from "../http/request";
import type {
  OutsideChannel,
  NotificationsPage,
  UnreadSummary,
  RoomUnread,
  NotificationSettings,
  NotificationSettingsPatch,
  MorningBrief,
  ChatLinkPreview,
  ChatLinkConfirm,
  AdminNotificationChannels,
  AdminChannelStatus,
} from "@/lib/notifications/notification-types";
import { parseRoute } from "../navigation/parse-route";
import { type AppRoute } from "../navigation/route-types";

export const CHANNEL_LABELS: Record<OutsideChannel, string> = {
  push: "Browser push",
  email: "Email",
  teams: "Microsoft Teams",
};

export const formatBadgeCount = (n: number, cap = 100): string => (n >= cap ? `${cap - 1}+` : String(n));

export function parseNotificationLink(link: string): AppRoute {
  if (!link || !link.startsWith("/") || link.startsWith("//")) return { view: "notifications", tab: "list" };
  const url = new URL(link, "https://conclave.local");
  return parseRoute(url.pathname, url.search, url.hash);
}

export const notificationsApi = {
  list: (opts?: { unread?: boolean; category?: string; before?: string; limit?: number }) =>
    req<NotificationsPage>(
      "GET",
      `/api/notifications${qs({
        unread: opts?.unread || undefined,
        category: opts?.category,
        before: opts?.before,
        limit: opts?.limit || undefined,
      })}`,
    ),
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
    body: { message_id?: string; thread_root_id?: string; unread?: boolean; muted?: boolean },
  ) => req<RoomUnread>("POST", `/api/spaces/${enc(spaceId)}/read-state`, body),
  settings: () => req<NotificationSettings>("GET", "/api/notification-settings"),
  saveSettings: (patch: NotificationSettingsPatch) =>
    req<NotificationSettings>("PUT", "/api/notification-settings", patch),
  addPush: (body: { endpoint: string; p256dh: string; auth: string; device?: string }) =>
    req<{ subscription_id: string }>("POST", "/api/push-subscriptions", body),
  removePush: (endpoint: string) =>
    req<{ removed: number }>("POST", "/api/push-subscriptions/remove", { endpoint }),
  brief: () => req<MorningBrief>("GET", "/api/morning-brief"),
  previewChatLink: (token: string) => req<ChatLinkPreview>("POST", "/api/chat-accounts/link", { token }),
  confirmChatLink: (token: string) => req<ChatLinkConfirm>("POST", "/api/chat-accounts/confirm", { token }),
  unlinkChat: (provider: "teams") =>
    req<{ unlinked: boolean }>("POST", `/api/chat-accounts/${provider}/unlink`, {}),
  adminChannels: () => req<AdminNotificationChannels>("GET", "/api/notification-channels"),
  patchAdminChannel: (
    channel: OutsideChannel,
    patch: { enabled?: boolean; allow_body?: boolean; allow_decisions?: boolean },
  ) => req<{ channels: AdminChannelStatus[] }>("PATCH", `/api/notification-channels/${channel}`, patch),
  setPolicyOutside: (policyId: string, allowed: boolean) =>
    req<{ policy_id: string; decide_outside_app: boolean }>(
      "PUT",
      `/api/approval-policies/${enc(policyId)}/outside`,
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
    }>("GET", `/api/approvals/${enc(approvalId)}`),
};
