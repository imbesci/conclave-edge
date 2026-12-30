import { useEffect, useRef } from "react";

/** Start an interval that skips ticks while the document is hidden and resets its schedule on tab resume. */
export function startVisibleInterval(
  fn: () => void | Promise<unknown>,
  ms: number,
  options: { runOnResume?: boolean } = {},
): () => void {
  const { runOnResume = true } = options;
  let stopped = false;
  let inFlight = false;
  let timer: number | undefined;
  let resumeTimer: number | undefined;

  const invoke = () => {
    if (stopped || inFlight) return;
    if (typeof document !== "undefined" && document.hidden) return;
    inFlight = true;
    try {
      const res = fn();
      if (res && typeof (res as PromiseLike<unknown>).then === "function") {
        void Promise.resolve(res).finally(() => {
          inFlight = false;
        });
      } else {
        inFlight = false;
      }
    } catch (err) {
      inFlight = false;
      throw err;
    }
  };

  const schedule = () => {
    if (timer !== undefined) window.clearInterval(timer);
    timer = window.setInterval(invoke, ms);
  };

  schedule();

  const onVis = () => {
    if (stopped || typeof document === "undefined") return;
    if (document.hidden) {
      if (resumeTimer !== undefined) {
        window.clearTimeout(resumeTimer);
        resumeTimer = undefined;
      }
      if (timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
      return;
    }
    if (!runOnResume) {
      schedule();
      return;
    }
    // Reset the periodic interval and stagger resume slightly so tab focus never double-fires back-to-back.
    if (timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
    if (resumeTimer !== undefined) window.clearTimeout(resumeTimer);
    const staggerMs = Math.min(250, Math.floor(Math.random() * 150));
    resumeTimer = window.setTimeout(() => {
      resumeTimer = undefined;
      if (stopped || (typeof document !== "undefined" && document.hidden)) return;
      schedule();
      invoke();
    }, staggerMs);
  };

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVis);
  }
  return () => {
    stopped = true;
    if (timer !== undefined) window.clearInterval(timer);
    if (resumeTimer !== undefined) window.clearTimeout(resumeTimer);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVis);
    }
  };
}

/** React hook wrapper around ``startVisibleInterval`` with stable callback ref. */
export function useVisibleInterval(
  fn: () => void | Promise<unknown>,
  ms: number | null | false,
  options: { runOnResume?: boolean } = {},
): void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const runOnResume = options.runOnResume ?? true;
  useEffect(() => {
    if (!ms || ms <= 0) return;
    return startVisibleInterval(() => fnRef.current(), ms, { runOnResume });
  }, [ms, runOnResume]);
}
