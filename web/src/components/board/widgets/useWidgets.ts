import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ApiError } from "@/lib/http/request";
import { useVisibleInterval } from "@/lib/interface/visibility-poll";
import type { Widget } from "@/lib/widgets/widget-types";

const LOOK_AGAIN_MS = 60_000;

export function useWidgets<T extends { widgets: Widget[] }>(
  get: () => Promise<T>,
  read: (what: { widget_ids: string[]; force: boolean }) => Promise<T>,
) {
  const [board, setBoard] = useState<T | null>(null);
  const [problem, setProblem] = useState("");
  const [stale, setStale] = useState("");
  const [reading, setReading] = useState<Set<string>>(new Set());
  const changes = useRef(0);

  const show = useCallback((next: T, asOf: number) => {
    if (changes.current === asOf) setBoard(next);
  }, []);

  const refresh = useCallback(
    async (ids: string[], force = false) => {
      if (!ids.length) return;
      const asOf = changes.current;
      setReading((was) => new Set([...was, ...ids]));
      try {
        show(await read({ widget_ids: ids, force }), asOf);
        setStale("");
      } catch (err) {
        setStale((err as Error).message || "Couldn't refresh.");
        if (force) toast.error((err as Error).message || "Couldn't refresh.");
      } finally {
        setReading((was) => new Set([...was].filter((id) => !ids.includes(id))));
      }
    },
    [read, show],
  );

  const load = useCallback(async () => {
    const asOf = changes.current;
    try {
      const next = await get();
      show(next, asOf);
      setProblem("");
      await refresh(next.widgets.filter((w) => w.due).map((w) => w.widget_id));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) setBoard(null);
      setProblem((err as Error).message || "Couldn't load your widgets.");
    }
  }, [get, refresh, show]);
  useEffect(() => void load(), [load]);
  useVisibleInterval(load, LOOK_AGAIN_MS);

  const apply = async (
    change: ((b: T) => T) | null,
    save: () => Promise<unknown>,
    done?: string,
  ): Promise<boolean> => {
    changes.current += 1;
    if (change) setBoard((b) => b && change(b));
    try {
      await save();
      if (done) toast.success(done);
      return true;
    } catch (err) {
      toast.error((err as Error).message || "That didn't work. Try again.");
      return false;
    } finally {
      changes.current += 1;
      void load();
    }
  };

  return { board, problem, stale, reading, refresh, load, apply };
}
