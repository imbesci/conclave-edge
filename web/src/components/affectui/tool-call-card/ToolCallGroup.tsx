import { cn } from "@/lib/utils";
import { AlertCircle, ChevronDown, Wrench } from "lucide-react";
import { Children, isValidElement, useState, type ReactElement, type ReactNode } from "react";
import { MatrixLoader } from "../thinking-state/MatrixLoader";
import { formatMs } from "./tool-call-helpers";
import { useStopwatch } from "./useStopwatch";
import type { ToolCallCardProps } from "./tool-call-types";

export type ToolCallGroupProps = {
  children: ReactNode;
  label?: string;
  runningLabel?: string;
  duration?: number;
  failedCount?: number;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
};
export function ToolCallGroup({
  children,
  label,
  runningLabel,
  duration,
  failedCount,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  className,
}: ToolCallGroupProps) {
  const [openState, setOpenState] = useState(defaultOpen);
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };

  const items = Children.toArray(children).filter((c): c is ReactElement<ToolCallCardProps> =>
    isValidElement(c),
  );
  const running = items.some((c) => c.props.status === "running");
  const childFailed = items.filter((c) => c.props.status === "error").length;
  const errors = failedCount ?? childFailed;
  const failed = errors > 0;
  const measured = useStopwatch(running, undefined, true);
  const summed = items.reduce(
    (acc, c) => acc + (typeof c.props.duration === "number" ? c.props.duration : 0),
    0,
  );
  const totalMs = running ? (measured ?? 0) : (duration ?? (summed > 0 ? summed : measured));
  const title = running
    ? (runningLabel ?? `Running ${items.length} tool${items.length === 1 ? "" : "s"}…`)
    : (label ?? `Used ${items.length} tool${items.length === 1 ? "" : "s"}`);
  const announce = failed ? `${title}, ${errors} failed` : "";

  return (
    <div
      className={cn("ui-tool-group rounded-lg border border-border bg-card/60", className)}
      data-open={open || undefined}
      data-status={failed ? "error" : undefined}
    >
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="ui-tool-group__head flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
      >
        <span className="inline-flex items-center gap-2 min-w-0 truncate">
          {running ? (
            <MatrixLoader size={12} active />
          ) : failed ? (
            <AlertCircle size={13} className="shrink-0 text-destructive" />
          ) : (
            <Wrench size={13} className="ui-tool__ok shrink-0 text-muted-foreground" />
          )}
          <span className="ui-tool-group__label truncate">{title}</span>
          {failed && (
            <span className="shrink-0 text-[11.5px] text-destructive tabular-nums">· {errors} failed</span>
          )}
          {totalMs != null && totalMs > 0 && (
            <span className="shrink-0 text-[11.5px] opacity-75 tabular-nums">
              · {formatMs(totalMs, running)}
            </span>
          )}
        </span>
        <ChevronDown
          size={13}
          className={cn("ui-tool__chevron shrink-0 transition-transform", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="ui-tool-group__list flex flex-col gap-1.5 border-t border-border/60 p-2">
          {children}
        </div>
      )}
    </div>
  );
}
