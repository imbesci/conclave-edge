import { monitorsApi } from "@/lib/monitors/monitors-api";
import { type MonitorSummary } from "@/lib/monitors/monitor-types";
import { type Dispatch, type SetStateAction, useState, useCallback, useEffect, useMemo } from "react";

export type FilterTab = "all" | "attention" | "watching" | "paused";
export function useMonitorList(
  monitors: MonitorSummary[],
  setMonitors: Dispatch<SetStateAction<MonitorSummary[]>>,
  setLoading: Dispatch<SetStateAction<boolean>>,
): {
  error: string;
  load: (silent?: boolean) => Promise<void>;
  counts: { all: number; attention: number; watching: number; paused: number };
  tab: FilterTab;
  setTab: Dispatch<SetStateAction<FilterTab>>;
  spaceFilter: string;
  setSpaceFilter: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  filtered: MonitorSummary[];
} {
  const [error, setError] = useState("");
  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      setMonitors((await monitorsApi.list(undefined, 200)).monitors);
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load monitors.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load(false);
  }, [load]);
  const counts = useMemo(() => {
    let attention = 0,
      watching = 0,
      paused = 0;
    for (const m of monitors) {
      if (m.state === "attention" || m.state === "confirm") attention += 1;
      else if (m.state === "watching") watching += 1;
      else if (m.state === "paused") paused += 1;
    }
    return { all: monitors.length, attention, watching, paused };
  }, [monitors]);
  const [tab, setTab] = useState<FilterTab>("all");
  const [spaceFilter, setSpaceFilter] = useState("");
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monitors.filter((m) => {
      if (tab === "attention" && m.state !== "attention" && m.state !== "confirm") return false;
      if (tab === "watching" && m.state !== "watching") return false;
      if (tab === "paused" && m.state !== "paused") return false;
      if (spaceFilter && m.space_id !== spaceFilter) return false;
      if (q) {
        const hay = [m.name, m.space_name, ...m.subjects.map((s) => s.name), ...m.figures.map((f) => f.name)]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [monitors, tab, spaceFilter, search]);
  return { error, load, counts, tab, setTab, spaceFilter, setSpaceFilter, search, setSearch, filtered };
}
