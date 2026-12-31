import { useDialogLayerProps } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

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
