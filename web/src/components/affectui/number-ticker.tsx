import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type NumberTickerProps = {
  value: number;
  format?: Intl.NumberFormatOptions;
  /** Writes the number out instead of `format`, for values with their own units, such as "4.5x" or "325 bps". */
  write?: (value: number) => string;
  locale?: string;
  duration?: number;
  delay?: number;
  className?: string;
};

export function NumberTicker({ value, format, write, locale, duration = 600, delay = 0, className }: NumberTickerProps) {
  const fmtKey = JSON.stringify(format ?? {});
  const fmt = useMemo(() => new Intl.NumberFormat(locale, format), [locale, fmtKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const valid = Number.isFinite(value);
  const [shown, setShown] = useState(valid ? value : 0);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  useEffect(() => {
    if (!valid) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = shownRef.current;
    if (reduced || duration <= 0 || from === value) {
      setShown(value);
      return;
    }
    let raf = 0;
    const timer = window.setTimeout(() => {
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - (1 - t) ** 3;
        setShown(from + (value - from) * eased);
        if (t < 1) raf = requestAnimationFrame(tick);
        else setShown(value);
      };
      raf = requestAnimationFrame(tick);
    }, Math.max(0, delay));
    return () => {
      window.clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [value, valid, duration, delay]);

  const text = write ?? fmt.format;
  const finalText = valid ? text(value) : "–";
  const displayText = valid ? text(shown) : "–";
  return (
    <span className={cn("tabular-nums font-mono", className)} aria-live="polite" aria-label={finalText}>
      <span aria-hidden="true">{displayText}</span>
    </span>
  );
}
