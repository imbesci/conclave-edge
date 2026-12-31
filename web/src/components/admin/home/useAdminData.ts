import { can, adminParts } from "@/lib/account/access";
import {
  api,
  getCachedAdmin,
  getCacheEpoch,
  setCachedAdmin,
  type AdminCacheEntry,
  type Person,
} from "@/lib/api";
import { type FeatureFlagMap, useFeatures } from "@/lib/account/feature-flags";
import type { AdminTab } from "@/lib/navigation/route-types";
import { useMemo, useState, useCallback, useEffect, type Dispatch, type SetStateAction } from "react";

export type AdminData = Parameters<typeof setCachedAdmin>[0];
export const GROUPS: { id: string; label: string; tabs: { id: AdminTab; label: string }[] }[] = [
  {
    id: "access",
    label: "Access",
    tabs: [
      { id: "roles", label: "Roles" },
      { id: "divisions", label: "Divisions" },
    ],
  },
  {
    id: "rules",
    label: "Rules",
    tabs: [
      { id: "approvals", label: "Approval rules" },
      { id: "playbooks", label: "Playbooks" },
    ],
  },
  {
    id: "connections",
    label: "Connections",
    tabs: [
      { id: "connectors", label: "Connectors" },
      { id: "bridges", label: "Microsoft Teams" },
    ],
  },
  {
    id: "platform",
    label: "Platform",
    tabs: [
      { id: "platform", label: "Settings" },
      { id: "runs", label: "Running agents" },
      { id: "features", label: "Features" },
      { id: "quality", label: "Model quality" },
    ],
  },
  { id: "slide-packs", label: "Slide packs", tabs: [{ id: "slide-packs", label: "Slide packs" }] },
  { id: "spend", label: "Spend", tabs: [{ id: "spend", label: "Spend" }] },
];
export const EMPTY_ADMIN: AdminData = {
  policies: [],
  playbooks: [],
  schedules: [],
  divisions: [],
  platform: undefined,
  platformHistory: [],
  connectors: [],
  bindings: [],
  adminDivSpaces: [],
  secrets: undefined,
};
type UseAdminLoadingOptions = {
  initialTab: AdminTab;
  onTabChange: ((tab: AdminTab) => void) | undefined;
  canViewPlatform: boolean;
  mayManageKeys: boolean;
  features: FeatureFlagMap;
  setTabState: Dispatch<SetStateAction<AdminTab>>;
};

function useAdminLoading({
  initialTab,
  onTabChange,
  canViewPlatform,
  mayManageKeys,
  features,
  setTabState,
}: UseAdminLoadingOptions) {
  const setTab = useCallback(
    (next: AdminTab) => {
      setTabState(next);
      onTabChange?.(next);
    },
    [onTabChange],
  );
  useEffect(() => setTabState(initialTab), [initialTab]);
  const canPlaybooks = features["playbooks"] !== false;
  const canTeams = features["microsoft_teams"] !== false;
  const [refreshing, setRefreshing] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [data, setData] = useState<AdminData>(() => ({ ...EMPTY_ADMIN, ...getCachedAdmin() }));
  const loadAll = useCallback(async () => {
    setRefreshing(true);
    const ep = getCacheEpoch();
    try {
      const specs = [
        ["policies", "Approval rules", () => api.approvalPolicies()],
        ["playbooks", "Playbooks", () => (canPlaybooks ? api.playbooks() : Promise.resolve([]))],
        ["schedules", "Schedules", () => (canPlaybooks ? api.schedules() : Promise.resolve([]))],
        ["divisions", "Divisions", () => api.divisions()],
        [
          "platform",
          "Platform config",
          () => (canViewPlatform ? api.platformConfig() : Promise.resolve(undefined)),
        ],
        [
          "platformHistory",
          "Platform history",
          () => (canViewPlatform ? api.platformConfigHistory() : Promise.resolve([])),
        ],
        ["connectors", "Connectors", () => (canViewPlatform ? api.connectors() : Promise.resolve([]))],
        ["bindings", "Channel bridges", () => (canTeams ? api.channelBindings() : Promise.resolve([]))],
        ["adminDivSpaces", "Division spaces", () => api.adminDivisionSpaces()],
        [
          "secrets",
          "Provider secrets",
          () => (mayManageKeys ? api.providerSecrets() : Promise.resolve(undefined)),
        ],
      ] as const;

      const settled = await Promise.allSettled(specs.map(([, , fn]) => fn()));
      const failed: string[] = [];
      const patch: Partial<AdminData> = {};
      const snapshot: AdminData = { ...EMPTY_ADMIN, ...getCachedAdmin() };

      settled.forEach((res, idx) => {
        const [key, label] = specs[idx]!;
        if (res.status === "fulfilled") {
          (patch as Record<string, unknown>)[key] = res.value;
          (snapshot as Record<string, unknown>)[key] = res.value;
        } else {
          failed.push(label);
        }
      });

      setLoadErrors(failed);
      if (Object.keys(patch).length > 0) setData((cur) => ({ ...cur, ...patch }));
      if (failed.length === 0) setCachedAdmin(snapshot, ep);
    } finally {
      setRefreshing(false);
    }
  }, [canViewPlatform, mayManageKeys, canPlaybooks, canTeams]);
  useEffect(() => void loadAll(), [loadAll]);
  return { setTab, refreshing, loadErrors, data, loadAll };
}

export function useAdminData(
  me: Person,
  initialTab: AdminTab,
  onTabChange: ((tab: AdminTab) => void) | undefined,
  canViewPlatform: boolean,
): {
  mayManageKeys: boolean;
  groups: { tabs: { id: AdminTab; label: string }[]; id: string; label: string }[];
  group: { tabs: { id: AdminTab; label: string }[]; id: string; label: string };
  tab: AdminTab;
  opens: (id: AdminTab) => boolean;
  setTab: (next: AdminTab) => void;
  refreshing: boolean;
  loadErrors: string[];
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
} {
  const mayManageKeys = can(me, "keys.manage");
  const features = useFeatures();
  const groups = useMemo(() => {
    const raw = adminParts(me);
    const open: Record<AdminTab, boolean> = {
      ...raw,
      playbooks: raw.playbooks && features["playbooks"] !== false,
      connectors: raw.connectors,
      bridges: raw.bridges && features["microsoft_teams"] !== false,
      quality: raw.quality && features["verification"] !== false,
      "slide-packs": raw["slide-packs"] && features["office_deliverables"] !== false,
    };
    return GROUPS.map((g) => ({ ...g, tabs: g.tabs.filter((t) => open[t.id]) })).filter((g) => g.tabs.length);
  }, [me, features]);
  const [chosenTab, setTabState] = useState<AdminTab>(initialTab);
  const group = groups.find((g) => g.tabs.some((t) => t.id === chosenTab)) ?? groups[0];
  const tab = group?.tabs.some((t) => t.id === chosenTab) ? chosenTab : group?.tabs[0]?.id;
  const opens = (id: AdminTab) => groups.some((g) => g.tabs.some((t) => t.id === id));
  const { setTab, refreshing, loadErrors, data, loadAll } = useAdminLoading({
    initialTab,
    onTabChange,
    canViewPlatform,
    mayManageKeys,
    features,
    setTabState,
  });
  return { mayManageKeys, groups, group, tab, opens, setTab, refreshing, loadErrors, data, loadAll };
}
