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
        { id: "personal", label: "Personal & Chat", count: personalMemories.length },
        { id: "shared", label: "Shared with me", count: shares.incoming.length },
        { id: "space", label: "Space context", count: spaceMemories.length },
        { id: "division", label: "Division standards", count: divisionMemories.length },
        { id: "candidates", label: "Suggested", count: candidateMemories.length },
        { id: "requests", label: "Pending requests", count: pendingRequests.length },
      ]}
    />
  );
}
