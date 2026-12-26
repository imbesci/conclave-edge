import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import type { EvidenceRef } from "@/lib/api";
import type { ScenarioHeadline } from "@/lib/scenarios";
import { cn } from "@/lib/utils";
import { useDialogLayerProps } from "../ui/Modal";
import { Button } from "../ui/primitives";
import { EvidenceLink } from "../viewers/EvidenceViewer";

export const SC_PAGE = "sc-page h-full overflow-y-auto bg-[var(--bg)] text-[var(--text)]";
export const SC_INNER = "max-w-[1280px] mx-auto px-6 pt-5 pb-12 max-sm:px-3 max-sm:pt-3.5 max-sm:pb-9 flex flex-col gap-[18px] max-sm:gap-3.5";
export const SC_PANEL = "bg-[var(--card)] border border-[var(--line)] rounded-xl shadow-[var(--shadow-card)] p-4 max-sm:p-3 min-w-0";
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
export const SC_TAB_ON = "bg-[var(--accent-bg)] border-[var(--accent-line)] text-[var(--accent-ink)] font-semibold";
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

export const CB_GRID = {
  cols2: "grid grid-cols-2 max-sm:grid-cols-1 gap-2.5 [&>*]:min-w-0",
  cols3: "grid grid-cols-3 max-sm:grid-cols-1 gap-2 [&>*]:min-w-0",
  cols4: "grid grid-cols-4 max-sm:grid-cols-2 gap-2 [&>*]:min-w-0",
  period: "grid grid-cols-[120px_minmax(0,1fr)] max-sm:grid-cols-1 gap-2.5 [&>*]:min-w-0",
  twoAct: "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1.5 items-center [&>*]:min-w-0",
  threeAct:
    "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_120px_auto] max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:[&>:nth-child(1)]:col-span-full max-sm:[&>:nth-child(2)]:col-span-full gap-2 items-end [&>*]:min-w-0",
  meta:
    "grid grid-cols-[100px_140px_minmax(0,1fr)_auto] max-sm:grid-cols-2 max-sm:[&>:nth-child(3)]:col-span-full max-sm:[&>:nth-child(4)]:col-span-full gap-2 items-center [&>*]:min-w-0",
  formula:
    "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_120px_80px_auto] max-sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] max-sm:[&>:nth-child(1)]:col-span-full max-sm:[&>:nth-child(2)]:col-span-full gap-2 items-end [&>*]:min-w-0",
  outOpts:
    "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] max-sm:grid-cols-2 max-sm:[&>:nth-child(4)]:col-span-full gap-2 items-center [&>*]:min-w-0",
  chart:
    "grid grid-cols-[minmax(0,1fr)_90px_140px_140px_auto] max-sm:grid-cols-2 max-sm:[&>:nth-child(1)]:col-span-full max-sm:[&>:nth-child(5)]:col-span-full max-sm:[&>:nth-child(5)]:justify-self-end gap-2 items-end [&>*]:min-w-0",
  testExpect:
    "grid grid-cols-[minmax(0,1fr)_120px_115px_auto] max-sm:grid-cols-2 max-sm:[&>:nth-child(1)]:col-span-full max-sm:[&>:nth-child(4)]:col-span-full max-sm:[&>:nth-child(4)]:justify-self-end gap-2 items-end [&>*]:min-w-0",
} as const;

export function ScField({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-[5px]", className)}>
      <label htmlFor={htmlFor} className="text-[12.5px] font-[550] text-[var(--text)]">
        {label}
      </label>
      {children}
      {hint && <span className="lbl text-[11.5px]">{hint}</span>}
    </div>
  );
}

export function ScBanner({
  tone = "info",
  role = "status",
  testId,
  className,
  action,
  children,
}: {
  tone?: "info" | "warn";
  role?: "status" | "alert";
  testId?: string;
  className?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      data-testid={testId}
      className={cn(
        "flex items-center justify-between gap-2.5 flex-wrap px-3.5 py-2.5 rounded-[10px] border text-[13px]",
        tone === "warn"
          ? "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]"
          : "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--accent-ink)]",
        className,
      )}
    >
      {children}
      {action}
    </div>
  );
}

export function AssumptionTag({
  source,
  setByName,
  spaceId,
}: {
  source?: EvidenceRef | null;
  setByName?: string | null;
  spaceId: string;
}) {
  if (source) return <EvidenceLink evidence={source} context={{ spaceId }} />;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-[7px] py-px rounded-full border bg-[var(--card)] text-[11px]",
        setByName ? "border-[var(--accent-line)] text-[var(--accent-ink)]" : "border-[var(--line)] text-[var(--muted-text)]",
      )}
    >
      {setByName ? `Set by ${setByName}` : "Assumption"}
    </span>
  );
}

export function HeadlineMetrics({
  items,
  max = 3,
  colorGood = false,
}: {
  items: Pick<ScenarioHeadline, "label" | "text" | "tone">[];
  max?: number;
  colorGood?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(104px,1fr))] gap-x-4 gap-y-2.5">
      {items.slice(0, max).map((m, i) => (
        <div key={`${m.label}-${i}`} className="min-w-0">
          <div className="lbl text-xs [overflow-wrap:anywhere]">{m.label}</div>
          <div
            className={cn(
              "mt-px text-base font-semibold tracking-[-0.01em] tabular-nums",
              m.tone === "bad"
                ? "text-[var(--alert-ink)]"
                : colorGood && m.tone === "good"
                  ? "text-[var(--ok-ink)]"
                  : "text-[var(--text)]",
            )}
          >
            {m.text}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ScDialog({
  open,
  onClose,
  title,
  icon,
  ariaLabel,
  testId,
  widthClass = "max-w-[540px]",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  icon?: ReactNode;
  ariaLabel: string;
  testId?: string;
  widthClass?: string;
  children: ReactNode;
}) {
  const { modal, contentProps } = useDialogLayerProps();
  return (
    <Dialog.Root open={open} modal={modal} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay">
          <Dialog.Content
            aria-describedby={undefined}
            aria-label={ariaLabel}
            data-testid={testId}
            {...contentProps}
            className={cn("dialog max-h-[90vh] overflow-y-auto gap-0", widthClass)}
          >
            <div className="flex justify-between items-center gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {icon}
                <Dialog.Title className="m-0 text-[15px] font-semibold text-[var(--text)] truncate">
                  {title}
                </Dialog.Title>
              </div>
              <Dialog.Close asChild>
                <Button size="icon" variant="ghost" aria-label="Close">
                  <X size={15} />
                </Button>
              </Dialog.Close>
            </div>
            {children}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
