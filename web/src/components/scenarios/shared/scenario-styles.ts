import { cn } from "@/lib/utils";

export const SC_PAGE = "sc-page h-full overflow-y-auto bg-[var(--bg)] text-[var(--text)]";
export const SC_INNER =
  "max-w-[1280px] mx-auto px-6 pt-5 pb-12 max-sm:px-3 max-sm:pt-3.5 max-sm:pb-9 flex flex-col gap-[18px] max-sm:gap-3.5";
export const SC_PANEL =
  "bg-[var(--card)] border border-[var(--line)] rounded-xl shadow-[var(--shadow-card)] p-4 max-sm:p-3 min-w-0";
export const SC_PANEL_HEAD = "flex items-center justify-between gap-2 flex-wrap mb-3";
export const SC_PANEL_TITLE = "m-0 text-sm font-semibold tracking-[-0.01em]";
export const SC_TEXT_INPUT =
  "w-full h-8 rounded-[7px] border border-[var(--input)] bg-[var(--card)] text-[var(--text)] px-[9px] text-[13px] tabular-nums focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-1 focus-visible:border-[var(--ring)]";
export const SC_NUM_INPUT = cn(SC_TEXT_INPUT, "text-right font-mono");
export const SC_TEXTAREA =
  "w-full rounded-md border border-[var(--input)] bg-[var(--card)] text-[var(--text)] px-2.5 py-2 text-[12.5px] font-[inherit]";
export const SC_RANGE =
  "w-full h-5 accent-[var(--brand-accent)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-2 focus-visible:rounded";
export const SC_SWITCH =
  "inline-flex items-center gap-2 h-[30px] px-2.5 rounded-full border border-[var(--input)] bg-[var(--card)] text-[var(--text)] text-[12.5px] font-medium cursor-pointer aria-checked:border-[var(--brand-accent)] aria-checked:bg-[var(--accent-bg)] aria-checked:text-[var(--accent-ink)]";
export const SC_CASE_PILL =
  "inline-flex items-center gap-1.5 px-2.5 py-[5px] rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] text-[12.5px] font-medium cursor-pointer transition-colors hover:border-[var(--line-strong)]";
export const SC_CASE_PILL_ON = "border-[var(--brand-accent)] bg-[var(--accent-bg)] text-[var(--accent-ink)]";
export const SC_TABS =
  "flex items-center gap-1 border-b border-[var(--line)] pb-2 mb-3 flex-wrap max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:mb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
export const SC_TAB =
  "px-[11px] py-1.5 rounded-[7px] border border-transparent bg-transparent text-[var(--muted-text)] text-[13px] font-medium cursor-pointer max-sm:flex-none max-sm:whitespace-nowrap";
export const SC_TAB_ON =
  "bg-[var(--accent-bg)] border-[var(--accent-line)] text-[var(--accent-ink)] font-semibold";
export const SC_DIR_CARD =
  "bg-[var(--card)] border border-[var(--line)] rounded-xl p-[15px] shadow-[var(--shadow-card)] flex flex-col gap-2.5 min-w-0 transition-[border-color]";
export const SC_CARD_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-3";
export const SC_TABLE_WRAP = "w-full overflow-x-auto";
export const SC_TABLE =
  "w-full border-collapse text-[13px] tabular-nums [&_th]:px-2.5 [&_th]:py-2 [&_th]:border-b [&_th]:border-[var(--line)] [&_th]:text-left [&_th]:align-top [&_th]:text-[11.5px] [&_th]:font-semibold [&_th]:text-[var(--muted-text)] [&_th]:bg-[var(--surface-subtle)] [&_th]:whitespace-nowrap [&_td]:px-2.5 [&_td]:py-2 [&_td]:border-b [&_td]:border-[var(--line)] [&_td]:text-left [&_td]:align-top";
export const SC_NUM_CELL = "!text-right font-mono whitespace-nowrap";
export const SC_WORKING_ROW =
  "flex items-baseline justify-between gap-3 flex-wrap px-3 py-2.5 rounded-[9px] border border-[var(--line)] bg-[var(--surface-subtle)]";
export const SC_KPI =
  "bg-[var(--card)] border border-[var(--line)] rounded-[11px] px-3.5 py-[13px] shadow-[var(--shadow-card)] flex flex-col gap-1 min-w-0";
