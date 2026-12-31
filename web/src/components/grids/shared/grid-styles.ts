import type { CellProofTone } from "@/lib/grids/grid-review";

export const GRID_INPUT =
  "w-full h-8 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] text-[var(--text)] px-2.5 text-[13px] font-[inherit] focus-visible:outline-none focus-visible:border-[var(--ring)] focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--ring)_25%,transparent)]";

export const GRID_TEXTAREA =
  "w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] text-[var(--text)] px-2.5 py-2 text-[13px] font-[inherit] resize-y focus-visible:outline-none focus-visible:border-[var(--ring)] focus-visible:shadow-[0_0_0_2px_color-mix(in_srgb,var(--ring)_25%,transparent)]";

export const QUEUE_BOX =
  "border border-[var(--line)] rounded-lg bg-[var(--card)] max-h-[220px] overflow-y-auto divide-y divide-[var(--line)]";

export const QUEUE_ROW = "flex items-center justify-between gap-2 px-2.5 py-[7px] text-[12.5px]";

export const CONF_DOT: Record<string, string> = {
  high: "bg-[var(--ok)]",
  verified: "bg-[var(--ok)]",
  medium: "bg-[var(--muted-text)]",
  context: "bg-[var(--muted-text)]",
  low: "bg-[var(--warn-ink)]",
  warn: "bg-[var(--warn-ink)]",
  alert: "bg-[var(--destructive)]",
};

export const SPOTLIGHT_TONE: Record<CellProofTone, string> = {
  alert: "border-[var(--alert-line)] bg-[color-mix(in_srgb,var(--alert-bg)_55%,var(--card))]",
  warn: "border-[var(--warn-line)] bg-[color-mix(in_srgb,var(--warn-bg)_55%,var(--card))]",
  verified: "border-[color-mix(in_srgb,var(--ok-line)_65%,var(--line))]",
  signed: "border-[color-mix(in_srgb,var(--ok-line)_65%,var(--line))]",
  context: "",
  pending: "",
};
