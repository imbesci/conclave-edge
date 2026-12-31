import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, CheckCircle2, Edit3, Flag, ShieldCheck, X } from "lucide-react";
import type { ReactNode } from "react";

import type { CellProofTone } from "@/lib/grid-review";
import type { GridCellDetail } from "@/lib/grids";
import { cn, dateTime } from "@/lib/utils";
import { useDialogLayerProps } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";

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

export const HISTORY_KIND_LABELS: Record<string, string> = {
  agent: "Agent answer",
  correction: "Corrected",
  confirmation: "Confirmed",
  withdrawal: "Reverted to agent answer",
};

export function ProgressBar({ pct, done, className }: { pct: number; done?: boolean; className?: string }) {
  return (
    <div className={cn("h-[5px] rounded-full bg-[var(--surface-subtle)] overflow-hidden", className)}>
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-200",
          done ? "bg-[var(--ok)]" : "bg-[var(--brand-accent)]",
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function ProofBadge({
  tone,
  label,
  answerKind,
}: {
  tone: CellProofTone;
  label: string;
  answerKind?: string;
}) {
  if (!label) return null;
  const variant =
    tone === "signed"
      ? answerKind === "correction"
        ? "accent"
        : "success"
      : tone === "alert"
        ? "destructive"
        : tone === "warn"
          ? "warning"
          : tone === "verified"
            ? "success"
            : "secondary";
  return (
    <Badge variant={variant}>
      {answerKind === "correction" ? (
        <Edit3 size={11} />
      ) : answerKind === "confirmation" ? (
        <ShieldCheck size={11} />
      ) : tone === "verified" ? (
        <CheckCircle2 size={11} />
      ) : tone === "alert" ? (
        <AlertTriangle size={11} />
      ) : tone === "warn" ? (
        <Flag size={11} />
      ) : null}
      {label}
    </Badge>
  );
}

export function HistoryList({ items, className }: { items: GridCellDetail["history"]; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {items.map((h) => (
        <div
          key={h.answer_id}
          className="rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs flex flex-col gap-[3px]"
        >
          <div className="flex justify-between gap-2 flex-wrap">
            <strong>{HISTORY_KIND_LABELS[h.kind] ?? h.kind}</strong>
            <span className="lbl">{dateTime(h.created_at)}</span>
          </div>
          <div className="text-[var(--text)] [overflow-wrap:anywhere]">{h.display}</div>
          <div className="lbl">
            {h.kind === "agent" ? `Asked by ${h.created_by_name}` : h.created_by_name}
            {h.reason ? ` · ${h.reason}` : ""}
          </div>
        </div>
      ))}
    </div>
  );
}

export function GridDialog({
  open,
  onClose,
  title,
  ariaLabel,
  size = "md",
  headerExtra,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  ariaLabel?: string;
  size?: "md" | "sm";
  headerExtra?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { modal, contentProps } = useDialogLayerProps();
  return (
    <Dialog.Root
      open={open}
      modal={modal}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay z-[80] max-[680px]:px-2.5">
          <Dialog.Content
            aria-describedby={undefined}
            aria-label={ariaLabel}
            {...contentProps}
            className={cn(
              "dialog p-0 gap-0 overflow-hidden max-h-[calc(100vh-36px)] max-[680px]:max-h-[92dvh] rounded-xl",
              size === "sm" ? "max-w-[540px]" : "max-w-[820px]",
            )}
          >
            <div className="flex items-start justify-between gap-3 px-[18px] max-[680px]:px-3.5 py-3.5 border-b border-[var(--line)] shrink-0">
              <div className="min-w-0 flex-1">
                <Dialog.Title className="m-0 text-base font-semibold text-[var(--text)]">
                  {title}
                </Dialog.Title>
                {headerExtra}
              </div>
              <Dialog.Close asChild>
                <Button size="icon" variant="ghost" aria-label="Close">
                  <X size={15} />
                </Button>
              </Dialog.Close>
            </div>
            {footer ? (
              <>
                <div className="flex-1 overflow-y-auto px-[18px] max-[680px]:px-3.5 py-4 flex flex-col gap-3.5">
                  {children}
                </div>
                <div className="flex items-center justify-between gap-2.5 px-[18px] max-[680px]:px-3.5 py-3 border-t border-[var(--line)] bg-[var(--panel)] flex-wrap shrink-0">
                  {footer}
                </div>
              </>
            ) : (
              children
            )}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
