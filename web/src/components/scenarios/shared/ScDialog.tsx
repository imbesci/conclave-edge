import { useDialogLayerProps } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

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
    <Dialog.Root
      open={open}
      modal={modal}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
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
