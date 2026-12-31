import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useSyncExternalStore, type FormEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Button } from "./primitives";

const SIZE = {
  sm: "!max-w-[440px]",
  md: "!max-w-[560px]",
  lg: "!max-w-[660px]",
  xl: "!max-w-[680px]",
} as const;

const EXEMPT_OUTSIDE_SELECTOR = [
  "[data-sonner-toaster]",
  "[data-sonner-toast]",
  "[data-testid='evidence-panel']",
  ".evidence-modal-layer",
  "[data-testid='conclave-confirm']",
  ".confirm-overlay",
  "[data-testid='conclave-source-picker']",
  "[data-testid='conclave-reauth-overlay']",
].join(", ");

let evidencePanelCount = 0;
const evidenceListeners = new Set<() => void>();

export function setEvidencePanelOpen(open: boolean): void {
  const next = open ? 1 : 0;
  if (evidencePanelCount === next) return;
  evidencePanelCount = next;
  for (const fn of evidenceListeners) fn();
}

export function useEvidencePanelOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      evidenceListeners.add(cb);
      return () => evidenceListeners.delete(cb);
    },
    () => evidencePanelCount > 0,
    () => false,
  );
}

export function isExemptOutsideTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element && (!target.isConnected || Boolean(target.closest(EXEMPT_OUTSIDE_SELECTOR)))
  );
}

export function hasOpenRadixDialog(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'),
  );
}

export type RadixOutsideEvent = {
  target: EventTarget | null;
  detail?: { originalEvent?: { target?: EventTarget | null } };
  preventDefault: () => void;
};

export function useDialogLayerProps(opts?: {
  dismissOnOutside?: boolean;
  aboveEvidence?: boolean;
  onEscapeKeyDown?: (e: KeyboardEvent) => void;
}) {
  const dismissOnOutside = opts?.dismissOnOutside ?? true;
  const aboveEvidence = opts?.aboveEvidence ?? false;
  const evidenceOpen = useEvidencePanelOpen();
  const handleOutside = (e: RadixOutsideEvent) => {
    if (
      !dismissOnOutside ||
      isExemptOutsideTarget(e.target) ||
      isExemptOutsideTarget(e.detail?.originalEvent?.target ?? null)
    ) {
      e.preventDefault();
    }
  };
  return {
    modal: true as const,
    contentProps: {
      onPointerDownOutside: handleOutside,
      onInteractOutside: handleOutside,
      onFocusOutside: handleOutside,
      onEscapeKeyDown: (e: KeyboardEvent) => {
        if (evidenceOpen && !aboveEvidence) {
          e.preventDefault();
          return;
        }
        opts?.onEscapeKeyDown?.(e);
      },
    },
  };
}

export type ModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  ariaLabel?: string;
  size?: keyof typeof SIZE;
  formId?: string;
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  footer?: ReactNode;
  className?: string;
  overlayClassName?: string;
  bodyClassName?: string;
  footerClassName?: string;
  portal?: boolean;
  dismissOnOutside?: boolean;
  children: ReactNode;
};

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  ariaLabel,
  size = "lg",
  formId,
  onSubmit,
  footer,
  className,
  overlayClassName,
  bodyClassName,
  footerClassName,
  portal = true,
  dismissOnOutside = true,
  children,
}: ModalProps) {
  const { modal, contentProps } = useDialogLayerProps({ dismissOnOutside });
  const body = (
    <div className={cn("flex min-h-0 flex-1 flex-col gap-[13px] overflow-y-auto px-5 py-4", bodyClassName)}>
      {children}
    </div>
  );
  const foot = footer && (
    <div
      className={cn(
        "flex flex-none flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] bg-[var(--surface-subtle)] px-5 py-3",
        footerClassName,
      )}
    >
      {footer}
    </div>
  );

  const dialog = (
    <Dialog.Overlay className={cn("overlay", overlayClassName)}>
      <Dialog.Content
        aria-label={ariaLabel}
        aria-describedby={undefined}
        {...contentProps}
        className={cn(
          "dialog !gap-0 !overflow-hidden !p-0 !max-h-[90vh] max-[740px]:!max-h-[92dvh]",
          SIZE[size],
          className,
        )}
      >
        <div className="flex flex-none items-center justify-between gap-2.5 border-b border-[var(--line)] px-5 py-[15px]">
          <Dialog.Title className="!m-0 !text-[16px] font-semibold tracking-[-0.02em] text-[var(--text)]">
            {title}
          </Dialog.Title>
          <Dialog.Close asChild>
            <Button size="icon" variant="ghost" aria-label="Close">
              <X size={15} />
            </Button>
          </Dialog.Close>
        </div>
        {description && <Dialog.Description className="sr-only">{description}</Dialog.Description>}
        {onSubmit ? (
          <form id={formId} className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
            {body}
            {foot}
          </form>
        ) : (
          <>
            {body}
            {foot}
          </>
        )}
      </Dialog.Content>
    </Dialog.Overlay>
  );

  return (
    <Dialog.Root open={open} modal={modal} onOpenChange={onOpenChange}>
      {portal ? <Dialog.Portal>{dialog}</Dialog.Portal> : dialog}
    </Dialog.Root>
  );
}
