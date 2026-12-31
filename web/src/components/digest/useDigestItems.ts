import { type Person, type DigestItem, api } from "@/lib/api";
import { useUserPreferences } from "@/lib/account/preferences";
import { type Dispatch, type SetStateAction, useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import type { DigestTab } from "./digest-types";

export function useDigestItems(me: Person): {
  sensitivity: number;
  items: DigestItem[];
  suppressed: number;
  loading: boolean;
  load: (score: number, statusTab: DigestTab) => Promise<void>;
  tab: DigestTab;
  setTab: Dispatch<SetStateAction<DigestTab>>;
  handleSensitivityChange: (next: number) => void;
  busyId: string | null;
  setItemStatus: (item: DigestItem, status: "active" | "saved" | "dismissed" | "acted") => Promise<void>;
} {
  const { preferences, updatePreferences } = useUserPreferences();
  const savedSensitivity =
    typeof preferences.extras?.digest_sensitivity === "number"
      ? Math.max(0, Math.min(100, Math.round(preferences.extras.digest_sensitivity)))
      : 50;
  const [sensitivity, setSensitivity] = useState<number>(savedSensitivity);
  useEffect(() => {
    setSensitivity(savedSensitivity);
  }, [savedSensitivity]);
  const [items, setItems] = useState<DigestItem[]>([]);
  const [suppressed, setSuppressed] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async (score: number, statusTab: DigestTab) => {
    setLoading(true);
    try {
      const res = await api.digest({
        min_score: statusTab === "active" ? score : undefined,
        status: statusTab,
        limit: 60,
      });
      setItems(res.items);
      setSuppressed(res.suppressed_count);
    } catch (err) {
      toast.error((err as Error).message || "Could not load Daily Digest");
    } finally {
      setLoading(false);
    }
  }, []);
  const [tab, setTab] = useState<DigestTab>("active");
  useEffect(() => {
    void load(sensitivity, tab);
  }, [load, sensitivity, tab, me.principal_id]);
  const saveTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    [],
  );
  const handleSensitivityChange = (next: number) => {
    const clamped = Math.max(0, Math.min(100, next));
    setSensitivity(clamped);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void updatePreferences({ extras: { digest_sensitivity: clamped } }).catch(() => undefined);
    }, 350);
  };
  const [busyId, setBusyId] = useState<string | null>(null);
  const setItemStatus = async (item: DigestItem, status: "active" | "saved" | "dismissed" | "acted") => {
    if (busyId) return;
    setBusyId(item.item_id);
    try {
      await api.updateDigestItem(item.item_id, status);
      if (status === "dismissed") {
        toast.success("Dismissed — future digest runs will learn from this");
      } else if (status === "saved") {
        toast.success("Saved to your digest");
      }
      await load(sensitivity, tab);
    } catch (err) {
      toast.error((err as Error).message || "Could not update item");
    } finally {
      setBusyId(null);
    }
  };
  return {
    sensitivity,
    items,
    suppressed,
    loading,
    load,
    tab,
    setTab,
    handleSensitivityChange,
    busyId,
    setItemStatus,
  };
}
