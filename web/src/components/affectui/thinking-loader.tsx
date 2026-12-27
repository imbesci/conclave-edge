import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { formatThinkingElapsed, MatrixLoader, ShimmerText } from "./thinking-state";

export type ThinkingLoaderProps = {
  phases?: string[];
  interval?: number;
  phase?: number;
  loop?: boolean;
  done?: boolean;
  doneLabel?: string | ((seconds: number) => string);
  size?: "sm" | "md";
  variant?: "pill" | "plain";
  className?: string;
};

const DEFAULT_PHASES = ["Thinking", "Searching the web", "Reading sources", "Writing response"];

/**
 * Compact inline thinking indicator backed by the shared `MatrixLoader` + `ShimmerText` primitives.
 * For full multi-step source timelines, prefer `ThinkingState`.
 */
export function ThinkingLoader({
  phases: phasesProp = DEFAULT_PHASES,
  interval: intervalProp = 2200,
  phase,
  loop = false,
  done = false,
  doneLabel = (s) => `Thought for ${formatThinkingElapsed(s)}`,
  size = "md",
  variant = "pill",
  className,
}: ThinkingLoaderProps) {
  const given = Array.isArray(phasesProp) ? phasesProp.map((p) => String(p ?? "")) : [];
  const phases = given.length ? given : DEFAULT_PHASES.slice(0, 1);
  const interval = Number.isFinite(intervalProp) && intervalProp > 0 ? Math.max(intervalProp, 200) : 2200;
  const [step, setStep] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(() => (done ? null : Date.now()));
  const [seconds, setSeconds] = useState<number | null>(null);
  const prevDoneRef = useRef(done);

  useLayoutEffect(() => {
    const wasDone = prevDoneRef.current;
    prevDoneRef.current = done;
    if (done && !wasDone && startedAt !== null) {
      setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    } else if (!done && wasDone) {
      setSeconds(null);
      setStartedAt(Date.now());
      setStep(0);
    }
  }, [done, startedAt]);

  useEffect(() => {
    if (done || (phase !== undefined && Number.isFinite(phase)) || phases.length < 2) return;
    const id = window.setInterval(() => {
      setStep((s) => (s + 1 < phases.length ? s + 1 : loop ? 0 : s));
    }, interval);
    return () => window.clearInterval(id);
  }, [done, phase, phases.length, interval, loop]);

  const wanted = phase !== undefined && Number.isFinite(phase) ? Math.floor(phase) : step;
  const index = Math.min(Math.max(wanted, 0), Math.max(phases.length - 1, 0));
  const label = String(
    (done
      ? typeof doneLabel === "function"
        ? seconds !== null
          ? doneLabel(seconds)
          : "Done"
        : doneLabel
      : phases[index]) ?? "",
  );

  return (
    <span
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={cn(
        "inline-flex items-center gap-2 text-muted-foreground min-w-0 max-w-full",
        size === "sm" ? "text-xs" : "text-[13px]",
        variant === "pill" && "rounded-full border border-border bg-card px-2.5 py-1 shadow-xs",
        className,
      )}
    >
      {done ? (
        <Check size={size === "sm" ? 12 : 14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <MatrixLoader size={size === "sm" ? 12 : 14} active />
      )}
      <ShimmerText active={!done} className="truncate font-[450]">
        {label}
      </ShimmerText>
    </span>
  );
}
