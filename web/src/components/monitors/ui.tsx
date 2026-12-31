import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { useDialogLayerProps } from "../ui/Modal";
import { Button } from "../ui/primitives";

const BANNER_TONE = {
  info: "bg-[var(--accent-bg)] border-[var(--accent-line)] text-[var(--accent-ink)]",
  warn: "bg-[var(--warn-bg)] border-[var(--warn-line)] text-[var(--warn-ink)]",
  alert: "bg-[var(--alert-bg)] border-[var(--alert-line)] text-[var(--alert-ink)]",
} as const;

export function Banner({
  tone,
  role,
  action,
  children,
}: {
  tone: keyof typeof BANNER_TONE;
  role?: "status" | "alert";
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex items-center justify-between gap-3 flex-wrap rounded-[10px] border px-3.5 py-[11px] mb-3.5 text-[13px] leading-[1.45] [overflow-wrap:anywhere]",
        BANNER_TONE[tone],
      )}
    >
      <span className="flex items-center gap-2 min-w-0">{children}</span>
      {action}
    </div>
  );
}

export function SectionCard({
  title,
  right,
  ariaLabel,
  children,
  className,
}: {
  title: string;
  right?: ReactNode;
  ariaLabel?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={ariaLabel}
      className={cn(
        "bg-[var(--card)] border border-[var(--line)] rounded-xl p-4 shadow-[var(--shadow-card)] min-w-0",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <h2 className="m-0 text-sm font-semibold text-[var(--text)]">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function FieldRow({
  label,
  htmlFor,
  action,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  action?: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-[5px] min-w-0">
      <div className="flex items-center justify-between gap-2">
        {htmlFor ? (
          <label className="text-[12.5px] font-semibold text-[var(--text)]" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <span className="text-[12.5px] font-semibold text-[var(--text)]">{label}</span>
        )}
        {action}
      </div>
      {children}
      {hint && <div className="text-xs text-[var(--muted-text)]">{hint}</div>}
    </div>
  );
}

export function CheckItem({
  type = "checkbox",
  name,
  checked,
  onChange,
  label,
  className,
}: {
  type?: "checkbox" | "radio";
  name?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "inline-flex items-center gap-1.5 text-[13px] text-[var(--text)] cursor-pointer",
        className,
      )}
    >
      <input type={type} name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function MonitorDialog({
  open,
  onClose,
  title,
  ariaLabel,
  zIndexClass = "z-[90]",
  maxWidthClass = "max-w-[680px]",
  showClose = true,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  ariaLabel?: string;
  zIndexClass?: string;
  maxWidthClass?: string;
  showClose?: boolean;
  children: ReactNode;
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
        <Dialog.Overlay className={cn("overlay", zIndexClass)}>
          <Dialog.Content
            aria-describedby={undefined}
            aria-label={ariaLabel}
            {...contentProps}
            className={cn(
              "dialog p-0 gap-0 overflow-hidden max-h-[88dvh] max-sm:max-h-[92dvh] max-sm:rounded-xl border-[var(--line-strong)]",
              maxWidthClass,
            )}
          >
            <div className="flex items-center justify-between gap-2.5 px-[18px] py-3.5 border-b border-[var(--line)] shrink-0">
              <Dialog.Title className="m-0 text-base font-[650] text-[var(--text)]">{title}</Dialog.Title>
              {showClose && (
                <Dialog.Close asChild>
                  <Button size="icon" variant="ghost" aria-label="Close">
                    <X size={16} />
                  </Button>
                </Dialog.Close>
              )}
            </div>
            {children}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
