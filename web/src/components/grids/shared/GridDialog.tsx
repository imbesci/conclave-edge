import { useDialogLayerProps } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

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
