import { Tabs } from "../ui/Page";
import type { MemoryTabsProps } from "./memories-types";

export function MemoryTabs({ navigate, shares, tab, setTab, visibleMemoriesState }: MemoryTabsProps) {
  const { personalMemories, spaceMemories, divisionMemories, candidateMemories, pendingRequests } =
    visibleMemoriesState;

  return (
    <Tabs
      label="Memory governance scopes"
      value={tab}
      onChange={(next) => {
        setTab(next);
        navigate({ view: "memories", tab: next });
      }}
      items={[
        { id: "personal", label: "My Personal & Session", count: personalMemories.length },
        { id: "shared", label: "Shared with Me", count: shares.incoming.length },
        { id: "space", label: "Room Context", count: spaceMemories.length },
        { id: "division", label: "Division Standards", count: divisionMemories.length },
        { id: "candidates", label: "Learning / Suggested", count: candidateMemories.length },
        { id: "requests", label: "Pending Requests", count: pendingRequests.length },
      ]}
    />
  );
}
