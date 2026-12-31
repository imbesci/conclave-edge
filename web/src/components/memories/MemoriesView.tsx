import { Plus } from "lucide-react";

import { type Person } from "@/lib/api";
import type { GovernedMemory, MemoryShare } from "@/lib/memories/memory-types";
import { Page } from "../ui/Page";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { MemoryTabs } from "./MemoryTabs";
import { MemoryFilters } from "./MemoryFilters";
import { NewMemoryForm } from "./NewMemoryForm";
import { ShareRequestsList } from "./ShareRequestsList";
import { PublishRequestsList } from "./PublishRequestsList";
import { MemoryList } from "./MemoryList";
import type { MemoriesViewProps } from "./memories-view-props";
import { useMemoriesState } from "./hooks/useMemoriesState";
import { useMemoryCommands } from "./hooks/useMemoryCommands";
import { SelectedMemoryPane } from "./SelectedMemoryPane";

type MemoryLibraryProps = {
  me: Person;
  memoriesState: ReturnType<typeof useMemoriesState>;
  visibleMemories: GovernedMemory[];
  memoryCommands: ReturnType<typeof useMemoryCommands>;
  handleRespondShare: (sh: MemoryShare, action: "accept" | "reaccept" | "decline" | "mute") => Promise<void>;
};

function MemoryLibrary({
  me,
  memoriesState,
  visibleMemories,
  memoryCommands,
  handleRespondShare,
}: MemoryLibraryProps) {
  const {
    query,
    setQuery,
    tab,
    detail,
    detailLoading,
    visibleMemoriesState,
    newAuthority,
    setNewAuthority,
    creating,
    setCreating,
    newTitle,
    setNewTitle,
    newBody,
    setNewBody,
    newKind,
    setNewKind,
    memoryLibrary,
    memorySelection,
  } = memoriesState;
  const { memories, shares, requests, loading, loadAll } = memoryLibrary;
  const { selectedId, setSelectedId } = memorySelection;
  const { newMemoryForm, memoryActions, publishRequests } = memoryCommands;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <MemoryFilters
        query={query}
        setQuery={setQuery}
        tab={tab}
        visibleMemoriesState={visibleMemoriesState}
      />

      {creating && (
        <NewMemoryForm
          newAuthority={newAuthority}
          setNewAuthority={setNewAuthority}
          setCreating={setCreating}
          newTitle={newTitle}
          setNewTitle={setNewTitle}
          newBody={newBody}
          setNewBody={setNewBody}
          newKind={newKind}
          setNewKind={setNewKind}
          newMemoryForm={newMemoryForm}
        />
      )}

      {tab === "shared" && (
        <ShareRequestsList shares={shares} loadAll={loadAll} handleRespondShare={handleRespondShare} />
      )}

      {tab === "requests" && (
        <PublishRequestsList
          me={me}
          requests={requests}
          loadAll={loadAll}
          publishRequests={publishRequests}
        />
      )}

      {tab !== "shared" && tab !== "requests" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: detail || detailLoading ? "minmax(320px, 1fr) minmax(360px, 1.05fr)" : "1fr",
            gap: 16,
            alignItems: "start",
          }}
        >
          <MemoryList
            memories={memories}
            loading={loading}
            tab={tab}
            selectedId={selectedId}
            setSelectedId={setSelectedId}
            visibleMemories={visibleMemories}
            memoryActions={memoryActions}
          />

          {(detail || detailLoading) && (
            <SelectedMemoryPane me={me} memoriesState={memoriesState} memoryCommands={memoryCommands} />
          )}
        </div>
      )}
    </div>
  );
}

export function MemoriesView({ me, spaces, initialTab, focusMemoryId, navigate }: MemoriesViewProps) {
  const memoriesState = useMemoriesState(initialTab, focusMemoryId);
  const { memoryLibrary, tab, setTab, visibleMemoriesState, setCreating } = memoriesState;
  const { shares, autoEnabled } = memoryLibrary;
  const { visibleMemories } = visibleMemoriesState;
  const memoryCommands = useMemoryCommands(spaces, memoriesState);
  const { publishRequests } = memoryCommands;
  const { handleRespondShare } = publishRequests;
  return (
    <Page
      testId="conclave-memories-view"
      title="Memories"
      description="Inspect, edit, share, publish, or remove everything Conclave agents remember for you."
      actions={
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {!autoEnabled && <Badge variant="warning">Autonomous capture paused</Badge>}
          <Button variant="accent" size="sm" onClick={() => setCreating((v) => !v)}>
            <Plus size={14} /> New personal memory
          </Button>
        </div>
      }
      tabs={
        <MemoryTabs
          navigate={navigate}
          shares={shares}
          tab={tab}
          setTab={setTab}
          visibleMemoriesState={visibleMemoriesState}
        />
      }
    >
      <MemoryLibrary
        me={me}
        memoriesState={memoriesState}
        visibleMemories={visibleMemories}
        memoryCommands={memoryCommands}
        handleRespondShare={handleRespondShare}
      />
    </Page>
  );
}
