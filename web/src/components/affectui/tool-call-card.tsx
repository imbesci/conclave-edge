import { AlertCircle, Check, ChevronDown, Copy, RotateCcw, Wrench } from "lucide-react";
import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import { TOKEN_COLOR, tokenizeLines } from "./code-block";
import { MatrixLoader } from "./thinking-state";

export type ToolCallStatus = "running" | "success" | "error";

export type ToolCallCardProps = {
  name: string;
  summary?: ReactNode;
  icon?: ReactNode;
  status: ToolCallStatus;
  args?: unknown;
  result?: unknown;
  error?: string;
  startedAt?: number;
  duration?: number;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  openOnError?: boolean;
  onRetry?: () => void;
  maxCodeHeight?: number;
  className?: string;
};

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

function useStopwatch(running: boolean, startedAt: number | undefined, accumulate: boolean): number | null {
  const start = useRef<number | null>(null);
  const base = useRef(0);
  const [ms, setMs] = useState<number | null>(null);
  useEffect(() => {
    if (!running) {
      if (start.current !== null) {
        base.current += Date.now() - start.current;
        start.current = null;
        setMs(base.current);
      }
      return;
    }
    if (!accumulate) base.current = 0;
    start.current = startedAt ?? Date.now();
    const tick = () => setMs(base.current + Date.now() - (start.current ?? Date.now()));
    tick();
    const t = window.setInterval(tick, 100);
    return () => window.clearInterval(t);
  }, [running, startedAt, accumulate]);
  return ms;
}

function formatMs(ms?: number | null, live = false): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "";
  if (!live && ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  if (ms < 60_000) return `${(Math.floor(ms / 100) / 10).toFixed(1)}s`;
  const s = Math.floor(ms / 1000);
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(s / 3600);
  return h < 24
    ? `${h}h ${String(Math.floor(s / 60) % 60).padStart(2, "0")}m`
    : `${Math.floor(h / 24)}d ${h % 24}h`;
}

function formatPayload(val: unknown): string {
  if (typeof val === "string") {
    try {
      return JSON.stringify(JSON.parse(val), null, 2);
    } catch {
      return val;
    }
  }
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

function PayloadSection({ title, value, maxHeight }: { title: string; value: unknown; maxHeight: number }) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const text = formatPayload(value);
  const long = text.length > 800 || text.split("\n").length > 14;
  const trimmed = text.trimStart();
  const isJson = trimmed.startsWith("{") || trimmed.startsWith("[");
  const lines = isJson ? tokenizeLines(text, "json") : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {}
  };

  return (
    <div className="border-t border-border/60 px-3 py-2 first:border-t-0">
      <div className="mb-1 flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        <span>{title}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-accent hover:text-foreground"
          onClick={() => void copy()}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre
        className="m-0 overflow-auto rounded bg-muted/50 p-2 font-mono text-[11.5px] leading-relaxed text-foreground whitespace-pre-wrap break-words"
        style={!expanded ? { maxHeight: `${maxHeight}px` } : undefined}
      >
        {lines
          ? lines.map((tokens, i) => (
              <span key={i} className="block">
                {tokens.length === 0
                  ? "\n"
                  : tokens.map(([kind, part], j) =>
                      kind ? (
                        <span key={j} className={TOKEN_COLOR[kind]}>
                          {part}
                        </span>
                      ) : (
                        part
                      ),
                    )}
              </span>
            ))
          : text}
      </pre>
      {long && (
        <button
          type="button"
          className="mt-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Show less" : "Show all"}
        </button>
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
  const [openState, setOpenState] = useState(defaultOpen || (openOnError && status === "error"));
  const [prevStatus, setPrevStatus] = useState(status);
  const [autoOpened, setAutoOpened] = useState(openOnError && status === "error" && !defaultOpen);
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
