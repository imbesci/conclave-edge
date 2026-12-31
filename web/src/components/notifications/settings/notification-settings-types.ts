import type { OutsideChannel } from "@/lib/notifications/notification-types";

export const CARD_CLS =
  "flex min-w-0 max-w-full flex-col gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[18px] py-4 max-[540px]:px-3 max-[540px]:py-[13px]";
export const CARD_HEAD_CLS =
  "flex flex-wrap items-start justify-between gap-2.5 [&_h2]:m-0 [&_h2]:text-[14.5px] [&_h2]:font-semibold";
export const GRID2_CLS =
  "grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-3 [&_select]:min-w-0 [&_select]:max-w-full [&_input]:min-w-0 [&_input]:max-w-full";
export const CHECK_ROW_CLS = "flex cursor-pointer items-center gap-2 text-[13px] text-[var(--text)]";

export type Draft = {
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
