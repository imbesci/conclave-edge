import { AlertCircle, Check, ChevronDown, RotateCcw, Wrench } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { cn } from "@/lib/utils";
import { MatrixLoader } from "../thinking-state/MatrixLoader";
import type { ToolCallCardProps, ToolCallStatus } from "./tool-call-types";
import { useStopwatch } from "./useStopwatch";
import { formatMs } from "./tool-call-helpers";
import { PayloadSection } from "./PayloadSection";

type ToolCallCardBodyProps = {
  name: string;
  summary: ReactNode;
  icon: ReactNode;
  status: ToolCallStatus;
  args: unknown;
  result: unknown;
  error: string | undefined;
  onRetry: (() => void) | undefined;
  maxCodeHeight: number;
  className: string | undefined;
  panelId: string;
  open: boolean;
  setOpen: (next: boolean) => void;
  ms: number | null;
  hasDetails: boolean;
  announce: string;
};

function ToolCallCardBody({
  name,
  summary,
  icon,
  status,
  args,
  result,
  error,
  onRetry,
  maxCodeHeight,
  className,
  panelId,
  open,
  setOpen,
  ms,
  hasDetails,
  announce,
}: ToolCallCardBodyProps) {
  return (
    <div
      className={cn(
        "ui-tool rounded-lg border border-border bg-card text-[12.5px] overflow-hidden",
        status === "error" && "border-destructive/40",
        className,
      )}
      data-status={status}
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
          "ui-tool__head flex w-full items-center gap-2 px-2.5 py-2 text-left transition-colors",
          hasDetails && "cursor-pointer hover:bg-muted/40",
        )}
      >
        <span className="ui-tool__icon inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          {icon ?? <Wrench size={13} />}
        </span>
        <span className="ui-tool__main min-w-0 flex-1 truncate">
          <span className="ui-tool__name font-mono text-[12px] font-medium text-foreground">{name}</span>
          {summary && <span className="ml-2 text-muted-foreground">{summary}</span>}
        </span>
        <span className="ui-tool__status inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-muted-foreground tabular-nums">
          {status === "running" && <MatrixLoader size={12} active />}
          {status === "success" && (
            <Check size={13} className="ui-tool__ok text-emerald-600 dark:text-emerald-400" />
          )}
          {status === "error" && <AlertCircle size={13} className="text-destructive" />}
          <span>{status === "error" ? "Failed" : formatMs(ms, status === "running")}</span>
          {hasDetails && (
            <ChevronDown
              size={13}
              className={cn("ui-tool__chevron transition-transform", open && "rotate-180")}
            />
          )}
        </span>
      </button>

      {hasDetails && open && (
        <div id={panelId} className="ui-tool__sections">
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
  return (
    <ToolCallCardBody
      name={name}
      summary={summary}
      icon={icon}
      status={status}
      args={args}
      result={result}
      error={error}
      onRetry={onRetry}
      maxCodeHeight={maxCodeHeight}
      className={className}
      panelId={panelId}
      open={open}
      setOpen={setOpen}
      ms={ms}
      hasDetails={hasDetails}
      announce={announce}
    />
  );
}
