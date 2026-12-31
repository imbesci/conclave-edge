import { AlertCircle, Check, ChevronDown, RotateCcw, Wrench } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { MatrixLoader } from "../thinking-state/MatrixLoader";
import type { ToolCallCardProps } from "./tool-call-types";
import { useStopwatch } from "./useStopwatch";
import { formatMs } from "./tool-call-helpers";
import { PayloadSection } from "./PayloadSection";

export function ToolCallCard({
  name,
  summary,
  icon,
  status,
  args,
  result,
  error,
  startedAt,
  duration,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  openOnError = true,
  onRetry,
  maxCodeHeight = 220,
  variant = "card",
  className,
}: ToolCallCardProps) {
  const panelId = useId();
  const [autoOpened, setAutoOpened] = useState(openOnError && status === "error" && !defaultOpen);
  const [openState, setOpenState] = useState(defaultOpen || (openOnError && status === "error"));
  const [prevStatus, setPrevStatus] = useState(status);
  if (status !== prevStatus) {
    setPrevStatus(status);
    if (openProp === undefined && openOnError) {
      if (status === "error" && !openState) {
        setOpenState(true);
        setAutoOpened(true);
      } else if (prevStatus === "error" && autoOpened) {
        setOpenState(false);
        setAutoOpened(false);
      }
    }
  }
  const open = openProp ?? openState;
  const setOpen = (next: boolean) => {
    setAutoOpened(false);
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };
  const measured = useStopwatch(status === "running", startedAt, false);
  const ms = status === "running" ? (measured ?? 0) : (duration ?? measured);
  const hasDetails = args !== undefined || result !== undefined || Boolean(error) || status === "running";
  const announce =
    status === "running"
      ? `${name} running`
      : status === "success"
        ? `${name} finished`
        : `${name} failed${error ? `: ${error}` : ""}`;
  const minimal = variant === "minimal";

  return (
    <div
      className={cn(
        "ui-tool text-[12.5px]",
        minimal
          ? "min-w-0 max-w-full overflow-visible border-0 bg-transparent shadow-none"
          : "overflow-hidden rounded-lg border border-border bg-card",
        !minimal && status === "error" && "border-destructive/40",
        className,
      )}
      data-status={status}
      data-variant={variant}
      data-open={open || undefined}
    >
      <span className="sr-only" role="status" aria-live="polite">
        {announce}
      </span>
      <button
        type="button"
        aria-expanded={hasDetails ? open : undefined}
        aria-controls={hasDetails ? panelId : undefined}
        onClick={() => hasDetails && setOpen(!open)}
        className={cn(
          "ui-tool__head group flex items-center text-left transition-colors",
          minimal
            ? "-ml-[7px] min-h-[28px] w-auto max-w-full min-w-0 gap-[7px] rounded-md px-[7px] py-[3px] text-[13px] text-[var(--soft)]"
            : "w-full gap-2 px-2.5 py-2",
          hasDetails &&
            (minimal
              ? "cursor-pointer hover:bg-[var(--hover)] hover:text-foreground"
              : "cursor-pointer hover:bg-muted/40"),
        )}
      >
        <span
          className={cn(
            "ui-tool__icon inline-flex shrink-0 items-center justify-center text-muted-foreground",
            minimal ? "size-[15px] [&_svg]:size-[13px]" : "size-6 rounded-md bg-muted",
          )}
        >
          {icon ?? <Wrench size={13} />}
        </span>
        <span className={cn("ui-tool__main min-w-0 truncate", minimal ? "flex-[0_1_auto]" : "flex-1")}>
          <span
            className={cn(
              "ui-tool__name",
              minimal
                ? "font-sans text-[13px] font-[450] text-[var(--soft)] group-hover:text-foreground"
                : "font-mono text-[12px] font-medium text-foreground",
              minimal && open && "text-foreground",
            )}
          >
            {name}
          </span>
          {summary && <span className="ml-2 text-muted-foreground">{summary}</span>}
        </span>
        <span
          className={cn(
            "ui-tool__status inline-flex shrink-0 items-center text-muted-foreground tabular-nums",
            minimal ? "gap-[5px] text-[12px]" : "gap-1.5 text-[11.5px]",
          )}
        >
          {status === "running" && <MatrixLoader size={12} active />}
          {status === "success" && (
            <Check
              size={minimal ? 12 : 13}
              className={cn(
                "ui-tool__ok",
                minimal ? "text-muted-foreground opacity-70" : "text-emerald-600 dark:text-emerald-400",
              )}
            />
          )}
          {status === "error" && <AlertCircle size={13} className="text-destructive" />}
          <span>{status === "error" ? "Failed" : formatMs(ms, status === "running")}</span>
          {hasDetails && (
            <ChevronDown
              size={minimal ? 12 : 13}
              className={cn(
                "ui-tool__chevron transition-transform",
                minimal && "opacity-40 group-hover:opacity-90",
                minimal && open && "opacity-90",
                open && "rotate-180",
              )}
            />
          )}
        </span>
      </button>

      {hasDetails && open && (
        <div
          id={panelId}
          className={cn(
            "ui-tool__sections",
            minimal &&
              "my-1.5 ml-1.5 overflow-hidden rounded-lg border border-border bg-[var(--surface-subtle)]",
          )}
        >
          {error && (
            <div className="flex items-start justify-between gap-2 border-t border-destructive/25 bg-destructive/8 px-3 py-2 text-xs text-destructive">
              <span className="whitespace-pre-wrap break-words">{error}</span>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-destructive/30 bg-card px-2 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10"
                >
                  <RotateCcw size={11} />
                  Retry
                </button>
              )}
            </div>
          )}
          {args !== undefined && <PayloadSection title="Arguments" value={args} maxHeight={maxCodeHeight} />}
          {result !== undefined ? (
            <PayloadSection title="Result" value={result} maxHeight={maxCodeHeight} />
          ) : (
            status === "running" && (
              <div className="border-t border-border/60 px-3 py-2 text-[12px] text-muted-foreground">
                Waiting for result…
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
