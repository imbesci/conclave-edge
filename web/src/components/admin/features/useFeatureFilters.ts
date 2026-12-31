import {
  type FeatureCatalogResponse,
  type PrivateRoomPolicy,
  featureFlagsApi,
} from "@/lib/account/feature-flags";
import { ApiError } from "@/lib/http/request";
import { useState, useMemo } from "react";
import { toast } from "sonner";

export function useFeatureFilters(catalog: FeatureCatalogResponse | null, reloadAll: () => Promise<void>) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const runBusy = async (
    key: string,
    fn: () => Promise<void>,
    errMsg: string,
    onStale?: () => Promise<void> | void,
  ) => {
    setBusyKey(key);
    try {
      await fn();
    } catch (err) {
      toast.error((err as Error).message || errMsg);
      if (onStale && err instanceof ApiError && (err.status === 403 || err.status === 409)) {
        await onStale();
      }
    } finally {
      setBusyKey(null);
    }
  };
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const filteredFeatures = useMemo(() => {
    if (!catalog) return [];
    const q = search.trim().toLowerCase();
    return catalog.features.filter(
      (f) =>
        (category === "all" || f.category === category) &&
        (!q || [f.feature_key, f.display_name, f.description].some((s) => s.toLowerCase().includes(q))),
    );
  }, [catalog, category, search]);
  const pendingRequests = useMemo(
    () => (catalog?.requests ?? []).filter((r) => r.status === "pending" || r.status === "scheduled"),
    [catalog],
  );
  const recentRequests = useMemo(
    () =>
      (catalog?.requests ?? [])
        .filter((r) => r.status !== "pending" && r.status !== "scheduled")
        .slice(0, 15),
    [catalog],
  );
  const setFirmPrivateRoomPolicy = (policy: PrivateRoomPolicy) => {
    if (!catalog?.can_govern) return;
    void runBusy(
      "__settings__",
      async () => {
        await featureFlagsApi.updateSettings(policy);
        toast.success(
          policy === "intersection"
            ? "Private rooms now require every member to have a feature enabled"
            : "Private rooms now follow the acting user's feature flags",
        );
        await reloadAll();
      },
      "Could not save private room policy",
    );
  };
  return {
    busyKey,
    runBusy,
    search,
    setSearch,
    category,
    setCategory,
    filteredFeatures,
    pendingRequests,
    recentRequests,
    setFirmPrivateRoomPolicy,
  };
}
