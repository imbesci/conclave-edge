import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { createContext, useContext, type ComponentPropsWithoutRef, type ReactNode } from "react";

import { cn } from "@/lib/utils";

const HasTooltipProviderContext = createContext(false);

export function TooltipProvider({
  delayDuration = 200,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof TooltipPrimitive.Provider>) {
  return (
    <HasTooltipProviderContext value={true}>
      <TooltipPrimitive.Provider delayDuration={delayDuration} {...props}>
        {children}
      </TooltipPrimitive.Provider>
    </HasTooltipProviderContext>
  );
}

export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({
  className,
  sideOffset = 6,
  ...props
}: ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          "z-[var(--z-popover)] max-w-[260px] rounded-lg border border-border/60 bg-foreground px-2.5 py-1.5 text-[12px] font-medium leading-snug text-background shadow-md select-none",
          "animate-in fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          "data-[side=bottom]:slide-in-from-top-1 data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1 data-[side=top]:slide-in-from-bottom-1",
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}

export function Tip({
  label,
  shortcut,
  side = "top",
  align = "center",
  disabled = false,
  children,
}: {
  label?: ReactNode;
  shortcut?: string;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  disabled?: boolean;
  children: ReactNode;
}) {
  const hasProvider = useContext(HasTooltipProviderContext);
  if (!label || disabled) return <>{children}</>;
  const node = (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align}>
        <span className="inline-flex items-center gap-2">
          <span>{label}</span>
          {shortcut && (
            <kbd className="rounded bg-background/15 px-1.5 py-0.5 font-mono text-[10.5px] font-medium opacity-85">
              {shortcut}
            </kbd>
          )}
        </span>
      </TooltipContent>
    </Tooltip>
  );
  return hasProvider ? node : <TooltipProvider>{node}</TooltipProvider>;
}
