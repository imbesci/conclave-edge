import { useState, useEffect } from "react";

export function formatThinkingElapsed(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
export function LiveElapsedTimer({ startMs, className }: { startMs: number; className?: string }) {
  const [seconds, setSeconds] = useState<number>(() =>
    Math.max(0, Math.floor((Date.now() - startMs) / 1000)),
  );

  useEffect(() => {
    const compute = () => Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    setSeconds(compute());
    const id = window.setInterval(() => {
      const next = compute();
      setSeconds((prev) => (prev === next ? prev : next));
    }, 250);
    return () => window.clearInterval(id);
  }, [startMs]);

  return (
    <span aria-hidden="true" data-testid="thinking-state-timer" className={className}>
      {formatThinkingElapsed(seconds)}
    </span>
  );
}
