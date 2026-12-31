import type { MemoryAuthority, MemoryDetail, MemoryShare } from "@/lib/memories/memory-types";
import type { Dispatch, SetStateAction } from "react";

import type { AppRoute } from "@/lib/navigation/route-types";
import { useVisibleMemories } from "./hooks/useVisibleMemories";

export type MemoriesTab = "personal" | "shared" | "space" | "division" | "candidates" | "requests";
export const VALID_TABS = new Set<MemoriesTab>([
  "personal",
  "shared",
  "space",
  "division",
  "candidates",
  "requests",
]);
export type UseMemoryEditOptions = {
  editAuthority: MemoryAuthority;
  loadAll: () => Promise<void>;
  detail: MemoryDetail | null;
  setEditing: Dispatch<SetStateAction<boolean>>;
  editTitle: string;
  editBody: string;
  editKeywords: string;
  editOptIn: boolean;
  loadDetail: (id: string) => Promise<void>;
};
export type MemoryTabsProps = {
  navigate: (route: AppRoute) => void;
  shares: { incoming: MemoryShare[]; outgoing: MemoryShare[] };
  tab: MemoriesTab;
  setTab: Dispatch<SetStateAction<MemoriesTab>>;
  visibleMemoriesState: ReturnType<typeof useVisibleMemories>;
};
export type MemoryTechnicalDetailsProps = { detail: MemoryDetail };
export type UseMemoryDetailOptions = {
  setEditAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  selectedId: string | null;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  setDetail: Dispatch<SetStateAction<MemoryDetail | null>>;
  setDetailLoading: Dispatch<SetStateAction<boolean>>;
  setEditing: Dispatch<SetStateAction<boolean>>;
  setEditTitle: Dispatch<SetStateAction<string>>;
  setEditBody: Dispatch<SetStateAction<string>>;
  setEditKeywords: Dispatch<SetStateAction<string>>;
  setEditOptIn: Dispatch<SetStateAction<boolean>>;
  setShareOpen: Dispatch<SetStateAction<boolean>>;
};
