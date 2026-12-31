import { FolderPlus, Loader2, Plus, RefreshCw, Search, Table2 } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";

import { api, type Space, type Person } from "@/lib/api";
import type { FeatureViewProps } from "@/lib/account/features";
import { type GridSummary, type QuestionSet } from "@/lib/grids/grid-types";
import { Page, Tabs } from "../../ui/Page";
import { Button } from "@/components/ui/Button";
import { type EditingSet, LIST_GRID } from "./grids-types";
import { QuestionSetCard } from "./QuestionSetCard";
import { useGridLibrary } from "./useGridLibrary";
import { useGridWizard } from "./useGridWizard";
import { useGridLibraryActions } from "./useGridLibraryActions";
import { GridCards } from "./GridCards";
import { GridWizardDialog } from "./GridWizardDialog";
import { EditQuestionSetDialog } from "./EditQuestionSetDialog";
import type { AppRoute } from "@/lib/navigation/route-types";

type GridsHeaderActionsProps = {
  openWizard: () => void;
  setEditingSet: Dispatch<SetStateAction<EditingSet | null>>;
  tab: "grids" | "sets";
};

function GridsHeaderActions({ openWizard, setEditingSet, tab }: GridsHeaderActionsProps) {
  return (
    <>
      {tab === "sets" && (
        <Button
          variant="outline"
          onClick={() =>
            setEditingSet({ setId: null, name: "", description: "", spaceId: "", questions: [] })
          }
        >
          <Plus size={14} /> New question set
        </Button>
      )}
      <Button variant="accent" onClick={openWizard}>
        <Plus size={14} /> New data room
      </Button>
    </>
  );
}

type GridsFiltersProps = {
  activeSpaces: Space[];
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  spaceFilter: string;
  setSpaceFilter: Dispatch<SetStateAction<string>>;
};

function GridsFilters({ activeSpaces, query, setQuery, spaceFilter, setSpaceFilter }: GridsFiltersProps) {
  return (
    <div className="page-filters">
      <div className="page-search">
        <Search size={14} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search reviews"
          aria-label="Filter review grids"
        />
      </div>
      <div className="at-end">
        <select
          className="version-select"
          value={spaceFilter}
          onChange={(e) => setSpaceFilter(e.target.value)}
          aria-label="Filter by space"
        >
          <option value="">All spaces</option>
          {activeSpaces.map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

type NoGridsNoticeProps = { grids: GridSummary[]; openWizard: () => void };

function NoGridsNotice({ grids, openWizard }: NoGridsNoticeProps) {
  return (
    <div className="page-empty">
      <Table2 size={22} />
      <h2>{grids.length === 0 ? "No data rooms yet" : "No matching reviews"}</h2>
      <p>
        {grids.length === 0
          ? "Upload a set of files and ask the same questions of each. Every answer links to its page."
          : "Try clearing your search or choosing another space."}
      </p>
      {grids.length === 0 && (
        <Button variant="accent" onClick={openWizard}>
          <FolderPlus size={14} /> New data room
        </Button>
      )}
    </div>
  );
}

type QuestionSetListsProps = {
  setEditingSet: Dispatch<SetStateAction<EditingSet | null>>;
  handleDeleteSet: (s: QuestionSet) => Promise<void>;
  starterSets: QuestionSet[];
  savedSets: QuestionSet[];
};

function QuestionSetLists({ setEditingSet, handleDeleteSet, starterSets, savedSets }: QuestionSetListsProps) {
  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-col gap-2.5">
        <div className="text-[13px] font-semibold text-[var(--muted-text)]">
          Saved question sets ({savedSets.length})
        </div>
        {savedSets.length === 0 ? (
          <div className="lbl">
            You haven&apos;t saved any question sets yet. Create one here or save columns from any review
            grid.
          </div>
        ) : (
          <div className={LIST_GRID}>
            {savedSets.map((s) => (
              <QuestionSetCard
                key={s.set_id}
                s={s}
                onEdit={setEditingSet}
                onDelete={(x) => void handleDeleteSet(x)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2.5">
        <div className="text-[13px] font-semibold text-[var(--muted-text)]">Starter question sets</div>
        <div className={LIST_GRID}>
          {starterSets.map((s) => (
            <QuestionSetCard
              key={s.set_id}
              s={s}
              onEdit={setEditingSet}
              onDelete={(x) => void handleDeleteSet(x)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function useGridsDirectory(
  me: Person,
  spaces: Space[],
  navigate: (route: AppRoute, replace?: boolean) => void,
) {
  const activeSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [sets, setSets] = useState<QuestionSet[]>([]);
  const [grids, setGrids] = useState<GridSummary[]>([]);
  const gridLibrary = useGridLibrary(setGrids, setSets);
  const [peopleList, setPeopleList] = useState<Person[]>([]);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [roomMode, setRoomMode] = useState<"existing" | "new">("existing");
  const [memberSearch, setMemberSearch] = useState("");
  useEffect(() => {
    if (!wizardOpen || roomMode !== "new") return;
    void api
      .people(memberSearch)
      .then((res) => setPeopleList(res.filter((p) => p.principal_id !== me.principal_id)))
      .catch(() => undefined);
  }, [wizardOpen, roomMode, memberSearch, me.principal_id]);
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [chosenSpaceId, setChosenSpaceId] = useState("");
  const [newRoomName, setNewRoomName] = useState("");
  const [newRoomMembers, setNewRoomMembers] = useState<string[]>([]);
  const gridWizard = useGridWizard({
    activeSpaces,
    setWizardOpen,
    roomMode,
    setRoomMode,
    setWizardStep,
    chosenSpaceId,
    setChosenSpaceId,
    newRoomName,
    setNewRoomName,
    newRoomMembers,
    setNewRoomMembers,
    setSelectedFileIds,
  });
  const gridLibraryActions = useGridLibraryActions({
    navigate,
    setGrids,
    setSets,
    setWizardOpen,
    chosenSpaceId,
    selectedFileIds,
    gridWizard,
  });
  const [spaceFilter, setSpaceFilter] = useState("");
  const [query, setQuery] = useState("");
  const filteredGrids = useMemo(() => {
    const q = query.trim().toLowerCase();
    return grids.filter(
      (g) =>
        (!spaceFilter || g.space_id === spaceFilter) &&
        (!q || g.title.toLowerCase().includes(q) || g.space_name.toLowerCase().includes(q)),
    );
  }, [grids, query, spaceFilter]);
  const starterSets = useMemo(() => sets.filter((s) => s.starter), [sets]);
  const savedSets = useMemo(() => sets.filter((s) => !s.starter), [sets]);
  const [filesReload, setFilesReload] = useState(0);
  const [tab, setTab] = useState<"grids" | "sets">("grids");
  return {
    activeSpaces,
    sets,
    grids,
    gridLibrary,
    peopleList,
    wizardOpen,
    setWizardOpen,
    roomMode,
    setRoomMode,
    memberSearch,
    setMemberSearch,
    selectedFileIds,
    setSelectedFileIds,
    wizardStep,
    setWizardStep,
    chosenSpaceId,
    setChosenSpaceId,
    newRoomName,
    setNewRoomName,
    newRoomMembers,
    setNewRoomMembers,
    gridWizard,
    gridLibraryActions,
    spaceFilter,
    setSpaceFilter,
    query,
    setQuery,
    filteredGrids,
    starterSets,
    savedSets,
    filesReload,
    setFilesReload,
    tab,
    setTab,
  };
}

type GridWizardProps = { gridsDirectory: ReturnType<typeof useGridsDirectory> };

function GridWizard({ gridsDirectory }: GridWizardProps) {
  const {
    activeSpaces,
    sets,
    peopleList,
    wizardOpen,
    setWizardOpen,
    roomMode,
    setRoomMode,
    memberSearch,
    setMemberSearch,
    selectedFileIds,
    setSelectedFileIds,
    wizardStep,
    setWizardStep,
    chosenSpaceId,
    setChosenSpaceId,
    newRoomName,
    setNewRoomName,
    newRoomMembers,
    setNewRoomMembers,
    gridWizard,
    filesReload,
    setFilesReload,
    gridLibraryActions,
  } = gridsDirectory;
  const { creatingGrid, handleCreateGrid } = gridLibraryActions;
  return (
    <GridWizardDialog
      activeSpaces={activeSpaces}
      sets={sets}
      peopleList={peopleList}
      wizardOpen={wizardOpen}
      setWizardOpen={setWizardOpen}
      roomMode={roomMode}
      setRoomMode={setRoomMode}
      memberSearch={memberSearch}
      setMemberSearch={setMemberSearch}
      selectedFileIds={selectedFileIds}
      setSelectedFileIds={setSelectedFileIds}
      wizardStep={wizardStep}
      setWizardStep={setWizardStep}
      chosenSpaceId={chosenSpaceId}
      setChosenSpaceId={setChosenSpaceId}
      newRoomName={newRoomName}
      setNewRoomName={setNewRoomName}
      newRoomMembers={newRoomMembers}
      setNewRoomMembers={setNewRoomMembers}
      gridWizard={gridWizard}
      creatingGrid={creatingGrid}
      handleCreateGrid={handleCreateGrid}
      filesReload={filesReload}
      setFilesReload={setFilesReload}
    />
  );
}

export function GridsView({ me, spaces, navigate }: FeatureViewProps) {
  const gridsDirectory = useGridsDirectory(me, spaces, navigate);
  const {
    activeSpaces,
    sets,
    grids,
    gridLibrary,
    gridWizard,
    gridLibraryActions,
    spaceFilter,
    setSpaceFilter,
    query,
    setQuery,
    filteredGrids,
    starterSets,
    savedSets,
    tab,
    setTab,
  } = gridsDirectory;
  const { loading, error, loadAll } = gridLibrary;
  const { openWizard } = gridWizard;
  const { handleDeleteGrid, setEditingSet, handleDeleteSet } = gridLibraryActions;
  return (
    <Page
      title="Data rooms"
      actions={<GridsHeaderActions openWizard={openWizard} setEditingSet={setEditingSet} tab={tab} />}
      tabs={
        <Tabs
          label="Data rooms sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "grids", label: "Reviews", count: grids.length },
            { id: "sets", label: "Question sets", count: sets.length },
          ]}
        />
      }
    >
      {tab === "grids" && grids.length > 0 && (
        <GridsFilters
          activeSpaces={activeSpaces}
          query={query}
          setQuery={setQuery}
          spaceFilter={spaceFilter}
          setSpaceFilter={setSpaceFilter}
        />
      )}

      {error && (
        <div className="alert-box flex justify-between items-center gap-2.5">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void loadAll()}>
            <RefreshCw size={12} /> Try again
          </Button>
        </div>
      )}

      {loading ? (
        <div className="lbl flex items-center gap-2 py-6">
          <Loader2 size={15} className="animate-spin" /> Loading data rooms…
        </div>
      ) : tab === "grids" ? (
        filteredGrids.length === 0 ? (
          <NoGridsNotice grids={grids} openWizard={openWizard} />
        ) : (
          <GridCards
            me={me}
            navigate={navigate}
            handleDeleteGrid={handleDeleteGrid}
            filteredGrids={filteredGrids}
          />
        )
      ) : (
        <QuestionSetLists
          setEditingSet={setEditingSet}
          handleDeleteSet={handleDeleteSet}
          starterSets={starterSets}
          savedSets={savedSets}
        />
      )}

      <GridWizard gridsDirectory={gridsDirectory} />

      <EditQuestionSetDialog activeSpaces={activeSpaces} gridLibraryActions={gridLibraryActions} />
    </Page>
  );
}
