export type NotificationSeverity = "info" | "action" | "alert";
export type OutsideChannel = "push" | "email" | "teams";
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
export type NotificationsPage = { items: NotificationItem[]; next: string | null };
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
  approval_notifications?: number;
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
export type BriefLine = { text: string; safe: string; link: string; at: string | null };
export type BriefSection = { id: string; title: string; total: number; lines: BriefLine[] };
export type MorningBrief = { date: string; since: string; headline: string; sections: BriefSection[] };
export type ChatLinkPreview = { provider: "teams"; external_name: string; workspace_name: string };
export type ChatLinkConfirm = { provider: "teams"; code: string; expires_at: string };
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
