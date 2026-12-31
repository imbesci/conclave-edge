import {
  AlertTriangle,
  Check,
  Copy,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type Space, type Person } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import type { FeatureViewProps } from "@/lib/features";
import { gridsApi, type GridQuestion, type GridSummary, type QuestionSet } from "@/lib/grids";
import { cn, dateTime } from "@/lib/utils";
import { Page, Tabs } from "../ui/Page";
import { Badge, Button } from "../ui/primitives";
import { BulkUploader } from "./BulkUploader";
import { QuestionListBuilder } from "./QuestionEditor";
import { RoomFilePicker } from "./RoomFilePicker";
import { GRID_INPUT, GridDialog, ProgressBar, QUEUE_BOX, QUEUE_ROW } from "./ui";
import type { AppRoute } from "@/lib/router";

const LIST_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(min(310px,100%),1fr))] max-[680px]:grid-cols-1 gap-3";

type EditingSet = {
  setId: string | null;
  name: string;
  description: string;
  spaceId: string;
  questions: GridQuestion[];
};

function QuestionSetCard({
  s,
  onEdit,
  onDelete,
}: {
  s: QuestionSet;
  onEdit: (draft: EditingSet) => void;
  onDelete: (s: QuestionSet) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 px-3.5 py-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)]">
      <div className="flex justify-between gap-2 items-start">
        <div className="min-w-0 flex-1">
          <strong className="text-sm [overflow-wrap:anywhere]">{s.name}</strong>
          <div className="mt-[3px] flex items-center gap-2 flex-wrap text-xs text-[var(--muted-text)]">
            <Badge variant="outline">{s.questions.length} questions</Badge>
            {s.starter ? (
              <Badge variant="accent">Starter</Badge>
            ) : (
              <Badge variant="secondary" className="max-w-full" title={s.space_name || undefined}>
                <span className="truncate max-w-[min(200px,60vw)]">
                  {s.space_name ? `Shared · ${s.space_name}` : "Private to you"}
                </span>
              </Badge>
            )}
          </div>
        </div>
        <div className="inline-flex gap-0.5 shrink-0">
          {!s.starter && s.mine ? (
            <>
              <Button
                size="icon"
                variant="ghost"
                title="Edit question set"
                aria-label={`Edit ${s.name}`}
                onClick={() =>
                  onEdit({
                    setId: s.set_id,
                    name: s.name,
                    description: s.description,
                    spaceId: s.space_id ?? "",
                    questions: s.questions,
                  })
                }
              >
                <Pencil size={13} />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                title="Delete question set"
                aria-label={`Delete ${s.name}`}
                onClick={() => onDelete(s)}
              >
                <Trash2 size={13} />
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                onEdit({
                  setId: null,
                  name: `${s.name} (${s.starter ? "custom" : "copy"})`,
                  description: s.description,
                  spaceId: "",
                  questions: s.questions,
                })
              }
            >
              <Copy size={12} /> {s.starter ? "Customize" : "Copy"}
            </Button>
          )}
        </div>
      </div>
      {s.description && <div className="lbl">{s.description}</div>}
      <div className="lbl text-[11.5px]">
        {s.questions
          .slice(0, 6)
          .map((q) => q.title)
          .join(" · ")}
        {s.questions.length > 6 ? ` · +${s.questions.length - 6} more` : ""}
      </div>
    </div>
  );
}

function useGridLibrary(
  setGrids: Dispatch<SetStateAction<GridSummary[]>>,
  setSets: Dispatch<SetStateAction<QuestionSet[]>>,
) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [gList, sList] = await Promise.all([gridsApi.listGrids(), gridsApi.listQuestionSets()]);
      setGrids(gList);
      setSets(sList);
    } catch (err) {
      setError((err as Error).message || "Could not load data rooms.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadAll();
  }, [loadAll]);
  return { loading, error, loadAll };
}

type UseGridWizardOptions = {
  activeSpaces: Space[];
  setWizardOpen: Dispatch<SetStateAction<boolean>>;
  roomMode: "existing" | "new";
  setRoomMode: Dispatch<SetStateAction<"existing" | "new">>;
  setWizardStep: Dispatch<SetStateAction<2 | 1 | 3>>;
  chosenSpaceId: string;
  setChosenSpaceId: Dispatch<SetStateAction<string>>;
  newRoomName: string;
  setNewRoomName: Dispatch<SetStateAction<string>>;
  newRoomMembers: string[];
  setNewRoomMembers: Dispatch<SetStateAction<string[]>>;
  setSelectedFileIds: Dispatch<SetStateAction<string[]>>;
};

function useGridWizard({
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
}: UseGridWizardOptions) {
  const [gridTitle, setGridTitle] = useState("");
  const [wizardQuestions, setWizardQuestions] = useState<GridQuestion[]>([]);
  const [wizardSetIds, setWizardSetIds] = useState<string[]>([]);
  const openWizard = () => {
    const defaultSpace = activeSpaces.find((s) => s.kind === "private") ?? activeSpaces[0];
    setRoomMode(defaultSpace ? "existing" : "new");
    setChosenSpaceId(defaultSpace?.space_id ?? "");
    setNewRoomName("");
    setNewRoomMembers([]);
    setSelectedFileIds([]);
    setGridTitle("");
    setWizardQuestions([]);
    setWizardSetIds([]);
    setWizardStep(1);
    setWizardOpen(true);
  };
  const [creatingRoom, setCreatingRoom] = useState(false);
  const handleWizardStep1Next = async () => {
    if (roomMode === "new") {
      const trimmed = newRoomName.trim();
      if (!trimmed) return void toast.error("Enter a name for the new data room.");
      setCreatingRoom(true);
      try {
        const created = await api.newRoom(trimmed, newRoomMembers);
        setChosenSpaceId(created.space_id);
        setRoomMode("existing");
        if (!gridTitle.trim()) setGridTitle(`${trimmed} — Review`);
        setWizardStep(2);
      } catch (err) {
        toast.error((err as Error).message || "Could not create room");
      } finally {
        setCreatingRoom(false);
      }
      return;
    }
    if (!chosenSpaceId) return void toast.error("Choose a space first.");
    const sp = activeSpaces.find((s) => s.space_id === chosenSpaceId);
    if (!gridTitle.trim() && sp) setGridTitle(`${sp.name} — Review`);
    setWizardStep(2);
  };
  const applyQuestionSetToWizard = (s: QuestionSet) => {
    const existingTitles = new Set(wizardQuestions.map((q) => q.title.toLowerCase()));
    const toAdd = s.questions.filter((q) => !existingTitles.has(q.title.toLowerCase()));
    setWizardQuestions([...wizardQuestions, ...toAdd].slice(0, 40));
    if (!s.starter && !wizardSetIds.includes(s.set_id)) {
      setWizardSetIds((prev) => [...prev, s.set_id].slice(0, 10));
    }
    toast.success(`Added ${toAdd.length} question${toAdd.length === 1 ? "" : "s"} from “${s.name}”`);
  };
  return {
    gridTitle,
    setGridTitle,
    wizardQuestions,
    setWizardQuestions,
    wizardSetIds,
    openWizard,
    creatingRoom,
    handleWizardStep1Next,
    applyQuestionSetToWizard,
  };
}

type UseGridLibraryActionsOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  setGrids: Dispatch<SetStateAction<GridSummary[]>>;
  setSets: Dispatch<SetStateAction<QuestionSet[]>>;
  setWizardOpen: Dispatch<SetStateAction<boolean>>;
  chosenSpaceId: string;
  selectedFileIds: string[];
  gridWizard: ReturnType<typeof useGridWizard>;
};

function useGridLibraryActions({
  navigate,
  setGrids,
  setSets,
  setWizardOpen,
  chosenSpaceId,
  selectedFileIds,
  gridWizard,
}: UseGridLibraryActionsOptions) {
  const { gridTitle, wizardQuestions, wizardSetIds } = gridWizard;

  const [creatingGrid, setCreatingGrid] = useState(false);
  const handleCreateGrid = async () => {
    if (!chosenSpaceId || !gridTitle.trim() || !wizardQuestions.length || creatingGrid) return;
    setCreatingGrid(true);
    try {
      const created = await gridsApi.createGrid(chosenSpaceId, {
        title: gridTitle.trim(),
        questions: wizardQuestions,
        from_set_ids: wizardSetIds,
        artifact_ids: selectedFileIds,
      });
      setWizardOpen(false);
      if (created.files_too_old > 0) {
        toast.info(
          `${created.files_too_old} older file${created.files_too_old === 1 ? "" : "s"} couldn't be included because someone joined after they were uploaded.`,
        );
      }
      navigate({ view: "grid", gridId: created.grid_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not create review grid");
    } finally {
      setCreatingGrid(false);
    }
  };
  const handleDeleteGrid = async (e: React.MouseEvent, g: GridSummary) => {
    e.stopPropagation();
    if (
      !(await confirmDialog({
        title: `Delete review grid “${g.title}”?`,
        body: `The files stay in ${g.space_name}.`,
        confirm: "Delete",
        danger: true,
      }))
    )
      return;
    try {
      await gridsApi.deleteGrid(g.grid_id);
      setGrids((prev) => prev.filter((x) => x.grid_id !== g.grid_id));
      toast.success("Review grid deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete review grid");
    }
  };
  const [editingSet, setEditingSet] = useState<EditingSet | null>(null);
  const [savingSet, setSavingSet] = useState(false);
  const handleSaveSet = async () => {
    if (!editingSet || !editingSet.name.trim() || !editingSet.questions.length || savingSet) return;
    setSavingSet(true);
    try {
      const payload = {
        name: editingSet.name.trim(),
        description: editingSet.description.trim(),
        questions: editingSet.questions,
        space_id: editingSet.spaceId || null,
      };
      if (editingSet.setId) {
        await gridsApi.updateQuestionSet(editingSet.setId, payload);
        toast.success("Question set updated");
      } else {
        await gridsApi.createQuestionSet(payload);
        toast.success("Question set saved");
      }
      setEditingSet(null);
      setSets(await gridsApi.listQuestionSets());
    } catch (err) {
      toast.error((err as Error).message || "Could not save question set");
    } finally {
      setSavingSet(false);
    }
  };
  const handleDeleteSet = async (s: QuestionSet) => {
    if (
      !(await confirmDialog({ title: `Delete question set “${s.name}”?`, confirm: "Delete", danger: true }))
    )
      return;
    try {
      await gridsApi.deleteQuestionSet(s.set_id);
      setSets((prev) => prev.filter((x) => x.set_id !== s.set_id));
      toast.success("Question set deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete question set");
    }
  };
  return {
    creatingGrid,
    handleCreateGrid,
    handleDeleteGrid,
    editingSet,
    setEditingSet,
    savingSet,
    handleSaveSet,
    handleDeleteSet,
  };
}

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

type GridCardsProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  handleDeleteGrid: (e: React.MouseEvent, g: GridSummary) => Promise<void>;
  filteredGrids: GridSummary[];
};

function GridCards({ me, navigate, handleDeleteGrid, filteredGrids }: GridCardsProps) {
  return (
    <div className={LIST_GRID}>
      {filteredGrids.map((g) => {
        const pct = g.files > 0 ? Math.round((g.files_done / g.files) * 100) : 100;
        return (
          <div
            key={g.grid_id}
            role="button"
            tabIndex={0}
            className="grid-card flex flex-col gap-2.5 px-4 py-[15px] rounded-[10px] border border-[var(--line)] bg-[var(--card)] shadow-[var(--shadow-card)] text-left cursor-pointer transition-[border-color,box-shadow] min-w-0 hover:border-[var(--line-strong)] focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-2"
            onClick={() => navigate({ view: "grid", gridId: g.grid_id })}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                navigate({ view: "grid", gridId: g.grid_id });
              }
            }}
          >
            <div className="flex items-start justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex-1">
                <div
                  className="text-[15px] font-semibold text-[var(--text)] truncate min-w-0"
                  title={g.title}
                >
                  {g.title}
                </div>
                <div className="mt-[3px] flex items-center gap-2 flex-wrap text-xs text-[var(--muted-text)]">
                  <span className="truncate" title={g.space_name}>
                    {g.space_name}
                  </span>
                  <span>{dateTime(g.updated_at)}</span>
                </div>
              </div>
              {g.created_by === me.principal_id && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete ${g.title}`}
                  title="Delete review grid"
                  onClick={(e) => void handleDeleteGrid(e, g)}
                >
                  <Trash2 size={13} />
                </Button>
              )}
            </div>
            <ProgressBar pct={pct} done={g.open === 0 && g.files > 0} />
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted-text)] flex-wrap">
              <span>
                {g.files === 0
                  ? "No files yet"
                  : g.open > 0
                    ? `${g.files_done.toLocaleString()} of ${g.files.toLocaleString()} files done`
                    : `${g.files.toLocaleString()} ${g.files === 1 ? "file" : "files"} reviewed`}
              </span>
              <div className="inline-flex gap-2 items-center">
                {g.flagged > 0 && (
                  <span className="text-[var(--warn-ink)] font-medium">{g.flagged} flagged</span>
                )}
                {g.files_failed > 0 && (
                  <span className="text-[var(--alert-ink)] font-medium">{g.files_failed} failed</span>
                )}
              </div>
            </div>
          </div>
        );
      })}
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

type WizardStepsProps = {
  wizardStep: 2 | 1 | 3;
  setWizardStep: Dispatch<SetStateAction<2 | 1 | 3>>;
  chosenSpaceId: string;
};

function WizardSteps({ wizardStep, setWizardStep, chosenSpaceId }: WizardStepsProps) {
  return (
    <div className="flex items-center gap-2 flex-wrap mt-2">
      {(
        [
          [1, "1. Choose space"],
          [2, "2. Load files"],
          [3, "3. Questions"],
        ] as const
      ).map(([n, label]) => (
        <button
          key={n}
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 text-[12.5px] px-2.5 py-1 rounded-full border cursor-pointer",
            wizardStep === n
              ? "border-[var(--brand-accent)] bg-[var(--accent-bg)] text-[var(--accent-ink)] font-semibold"
              : wizardStep > n
                ? "border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok-ink)]"
                : "border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted-text)]",
          )}
          disabled={n > 1 && !chosenSpaceId}
          onClick={() => setWizardStep(n)}
        >
          {wizardStep > n && <Check size={12} />}
          {label}
        </button>
      ))}
    </div>
  );
}

type WizardFooterProps = {
  wizardStep: 2 | 1 | 3;
  setWizardStep: Dispatch<SetStateAction<2 | 1 | 3>>;
  selectedFileIds: string[];
  gridWizard: ReturnType<typeof useGridWizard>;
  creatingGrid: boolean;
  handleCreateGrid: () => Promise<void>;
};

function WizardFooter({
  wizardStep,
  setWizardStep,
  selectedFileIds,
  gridWizard,
  creatingGrid,
  handleCreateGrid,
}: WizardFooterProps) {
  const { gridTitle, wizardQuestions, creatingRoom, handleWizardStep1Next } = gridWizard;

  return (
    <>
      <div className="lbl">
        {wizardStep === 2 &&
          "Files still reading in the background can be added now — answers begin as each finishes."}
        {wizardStep === 3 &&
          `${selectedFileIds.length} file${selectedFileIds.length === 1 ? "" : "s"} · ${wizardQuestions.length} question${wizardQuestions.length === 1 ? "" : "s"}`}
      </div>
      <div className="flex gap-2">
        {wizardStep > 1 && (
          <Button variant="ghost" onClick={() => setWizardStep((wizardStep - 1) as 1 | 2)}>
            Back
          </Button>
        )}
        {wizardStep === 1 && (
          <Button variant="accent" disabled={creatingRoom} onClick={() => void handleWizardStep1Next()}>
            {creatingRoom ? "Creating room…" : "Continue"}
          </Button>
        )}
        {wizardStep === 2 && (
          <Button variant="accent" onClick={() => setWizardStep(3)}>
            Choose questions
          </Button>
        )}
        {wizardStep === 3 && (
          <Button
            variant="accent"
            disabled={creatingGrid || !gridTitle.trim() || wizardQuestions.length === 0}
            onClick={() => void handleCreateGrid()}
          >
            {creatingGrid ? "Starting grid…" : "Start review grid"}
          </Button>
        )}
      </div>
    </>
  );
}

type WizardFilesStepProps = {
  activeSpaces: Space[];
  roomMode: "existing" | "new";
  setRoomMode: Dispatch<SetStateAction<"existing" | "new">>;
  memberSearch: string;
  setMemberSearch: Dispatch<SetStateAction<string>>;
  peopleList: Person[];
  chosenSpaceId: string;
  setChosenSpaceId: Dispatch<SetStateAction<string>>;
  newRoomName: string;
  setNewRoomName: Dispatch<SetStateAction<string>>;
  newRoomMembers: string[];
  setNewRoomMembers: Dispatch<SetStateAction<string[]>>;
};

function WizardFilesStep({
  activeSpaces,
  roomMode,
  setRoomMode,
  memberSearch,
  setMemberSearch,
  peopleList,
  chosenSpaceId,
  setChosenSpaceId,
  newRoomName,
  setNewRoomName,
  newRoomMembers,
  setNewRoomMembers,
}: WizardFilesStepProps) {
  return (
    <>
      <div className="tab-strip compact self-start">
        <button
          type="button"
          className={cn(roomMode === "existing" && "on")}
          onClick={() => setRoomMode("existing")}
        >
          Use an existing space
        </button>
        <button type="button" className={cn(roomMode === "new" && "on")} onClick={() => setRoomMode("new")}>
          Create a new private room
        </button>
      </div>

      {roomMode === "existing" ? (
        <div className="flex flex-col gap-2">
          <label className="lbl" htmlFor="wizard-space-select">
            Files and answers stay within the chosen space&apos;s membership and access rules.
          </label>
          <select
            id="wizard-space-select"
            className="grids-select"
            value={chosenSpaceId}
            onChange={(e) => setChosenSpaceId(e.target.value)}
          >
            <option value="">Select a space…</option>
            {activeSpaces.map((s) => (
              <option key={s.space_id} value={s.space_id}>
                {s.name} (
                {s.kind === "division" ? "Division" : s.kind === "private" ? "Private room" : "Personal"})
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div>
            <label className="lbl block mb-1">Private room name</label>
            <input
              className={GRID_INPUT}
              value={newRoomName}
              maxLength={120}
              placeholder="e.g. Project Falcon Data Room"
              onChange={(e) => setNewRoomName(e.target.value)}
            />
          </div>
          <div>
            <label className="lbl block mb-1">
              Invite colleagues now (optional — adding people before uploading lets them see every file)
            </label>
            <input
              className={GRID_INPUT}
              value={memberSearch}
              placeholder="Search people…"
              onChange={(e) => setMemberSearch(e.target.value)}
            />
            <div className={cn(QUEUE_BOX, "mt-1.5 max-h-[160px]")}>
              {peopleList.map((p) => {
                const checked = newRoomMembers.includes(p.principal_id);
                return (
                  <label key={p.principal_id} className={cn(QUEUE_ROW, "cursor-pointer")}>
                    <span className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setNewRoomMembers((prev) =>
                            checked ? prev.filter((id) => id !== p.principal_id) : [...prev, p.principal_id],
                          )
                        }
                      />
                      <span>{p.display_name}</span>
                    </span>
                    <span className="lbl">{p.principal_id}</span>
                  </label>
                );
              })}
              {peopleList.length === 0 && <div className="lbl p-2.5">No matching people found.</div>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

type WizardUploaderProps = {
  chosenSpaceId: string;
  selectedFileIds: string[];
  setSelectedFileIds: Dispatch<SetStateAction<string[]>>;
  filesReload: number;
  setFilesReload: Dispatch<SetStateAction<number>>;
};

function WizardUploader({
  chosenSpaceId,
  selectedFileIds,
  setSelectedFileIds,
  filesReload,
  setFilesReload,
}: WizardUploaderProps) {
  return (
    <>
      <BulkUploader
        spaceId={chosenSpaceId}
        onArtifactsAdded={(ids) => {
          setSelectedFileIds((prev) => [...new Set([...prev, ...ids])]);
          setFilesReload((n) => n + 1);
        }}
      />
      <RoomFilePicker
        spaceId={chosenSpaceId}
        heading="Files in this room"
        selected={selectedFileIds}
        onChange={setSelectedFileIds}
        emptyText="No files in this room yet. Drop files above to start."
        reloadKey={filesReload}
      />
    </>
  );
}

type WizardQuestionsStepProps = {
  sets: QuestionSet[];
  gridWizard: ReturnType<typeof useGridWizard>;
};

function WizardQuestionsStep({ sets, gridWizard }: WizardQuestionsStepProps) {
  const { gridTitle, setGridTitle, wizardQuestions, setWizardQuestions, applyQuestionSetToWizard } =
    gridWizard;

  return (
    <>
      <div>
        <label className="lbl block mb-1">Review grid title</label>
        <input
          className={GRID_INPUT}
          value={gridTitle}
          maxLength={160}
          placeholder="e.g. Credit agreements — Q4 diligence"
          onChange={(e) => setGridTitle(e.target.value)}
        />
      </div>
      <div>
        <div className="lbl mb-1.5">Load a starter or saved question set</div>
        <div className="flex gap-1.5 flex-wrap">
          {sets.map((s) => (
            <Button key={s.set_id} size="sm" variant="outline" onClick={() => applyQuestionSetToWizard(s)}>
              <Plus size={12} /> {s.name} ({s.questions.length})
            </Button>
          ))}
        </div>
      </div>
      <div>
        <div className="text-[13px] font-semibold mb-1.5">Questions ({wizardQuestions.length} / 40)</div>
        <QuestionListBuilder questions={wizardQuestions} onChange={setWizardQuestions} />
      </div>
    </>
  );
}

type EditQuestionSetDialogProps = {
  activeSpaces: Space[];
  gridLibraryActions: ReturnType<typeof useGridLibraryActions>;
};

function EditQuestionSetDialog({ activeSpaces, gridLibraryActions }: EditQuestionSetDialogProps) {
  const { editingSet, setEditingSet, savingSet, handleSaveSet } = gridLibraryActions;

  return (
    <GridDialog
      open={Boolean(editingSet)}
      onClose={() => setEditingSet(null)}
      title={editingSet?.setId ? "Edit question set" : "New question set"}
      ariaLabel={editingSet?.setId ? "Edit question set" : "New question set"}
      footer={
        <>
          <span className="lbl">
            {editingSet?.questions.length === 0 && (
              <>
                <AlertTriangle size={12} className="inline mr-1 align-[-2px]" />
                Add at least one question to save.
              </>
            )}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setEditingSet(null)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              disabled={savingSet || !editingSet?.name.trim() || !editingSet?.questions.length}
              onClick={() => void handleSaveSet()}
            >
              {savingSet ? "Saving…" : "Save question set"}
            </Button>
          </div>
        </>
      }
    >
      {editingSet && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_220px] max-[680px]:grid-cols-1 gap-2.5 [&>*]:min-w-0">
            <div>
              <label className="lbl block mb-1">Name</label>
              <input
                className={GRID_INPUT}
                value={editingSet.name}
                maxLength={120}
                placeholder="e.g. Leveraged loan checklist"
                onChange={(e) => setEditingSet({ ...editingSet, name: e.target.value })}
              />
            </div>
            <div>
              <label className="lbl block mb-1">Visibility</label>
              <select
                className="grids-select !w-full !max-w-none"
                value={editingSet.spaceId}
                onChange={(e) => setEditingSet({ ...editingSet, spaceId: e.target.value })}
              >
                <option value="">Private to me</option>
                {activeSpaces.map((s) => (
                  <option key={s.space_id} value={s.space_id}>
                    Share with {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="lbl block mb-1">Description (optional)</label>
            <input
              className={GRID_INPUT}
              value={editingSet.description}
              maxLength={400}
              placeholder="When to use this set of questions"
              onChange={(e) => setEditingSet({ ...editingSet, description: e.target.value })}
            />
          </div>
          <div>
            <div className="text-[13px] font-semibold mb-1.5">
              Questions ({editingSet.questions.length} / 40)
            </div>
            <QuestionListBuilder
              questions={editingSet.questions}
              onChange={(qs) => setEditingSet({ ...editingSet, questions: qs })}
            />
          </div>
        </>
      )}
    </GridDialog>
  );
}

type GridWizardDialogProps = {
  activeSpaces: Space[];
  sets: QuestionSet[];
  peopleList: Person[];
  wizardOpen: boolean;
  setWizardOpen: Dispatch<SetStateAction<boolean>>;
  roomMode: "existing" | "new";
  setRoomMode: Dispatch<SetStateAction<"existing" | "new">>;
  memberSearch: string;
  setMemberSearch: Dispatch<SetStateAction<string>>;
  selectedFileIds: string[];
  setSelectedFileIds: Dispatch<SetStateAction<string[]>>;
  wizardStep: 2 | 1 | 3;
  setWizardStep: Dispatch<SetStateAction<2 | 1 | 3>>;
  chosenSpaceId: string;
  setChosenSpaceId: Dispatch<SetStateAction<string>>;
  newRoomName: string;
  setNewRoomName: Dispatch<SetStateAction<string>>;
  newRoomMembers: string[];
  setNewRoomMembers: Dispatch<SetStateAction<string[]>>;
  gridWizard: ReturnType<typeof useGridWizard>;
  creatingGrid: boolean;
  handleCreateGrid: () => Promise<void>;
  filesReload: number;
  setFilesReload: Dispatch<SetStateAction<number>>;
};

function GridWizardDialog({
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
  creatingGrid,
  handleCreateGrid,
  filesReload,
  setFilesReload,
}: GridWizardDialogProps) {
  return (
    <GridDialog
      open={wizardOpen}
      onClose={() => setWizardOpen(false)}
      title="New data room"
      ariaLabel="New data room"
      headerExtra={
        <WizardSteps wizardStep={wizardStep} setWizardStep={setWizardStep} chosenSpaceId={chosenSpaceId} />
      }
      footer={
        <WizardFooter
          wizardStep={wizardStep}
          setWizardStep={setWizardStep}
          selectedFileIds={selectedFileIds}
          gridWizard={gridWizard}
          creatingGrid={creatingGrid}
          handleCreateGrid={handleCreateGrid}
        />
      }
    >
      {wizardStep === 1 && (
        <WizardFilesStep
          activeSpaces={activeSpaces}
          roomMode={roomMode}
          setRoomMode={setRoomMode}
          memberSearch={memberSearch}
          setMemberSearch={setMemberSearch}
          peopleList={peopleList}
          chosenSpaceId={chosenSpaceId}
          setChosenSpaceId={setChosenSpaceId}
          newRoomName={newRoomName}
          setNewRoomName={setNewRoomName}
          newRoomMembers={newRoomMembers}
          setNewRoomMembers={setNewRoomMembers}
        />
      )}

      {wizardStep === 2 && chosenSpaceId && (
        <WizardUploader
          chosenSpaceId={chosenSpaceId}
          selectedFileIds={selectedFileIds}
          setSelectedFileIds={setSelectedFileIds}
          filesReload={filesReload}
          setFilesReload={setFilesReload}
        />
      )}

      {wizardStep === 3 && <WizardQuestionsStep sets={sets} gridWizard={gridWizard} />}
    </GridDialog>
  );
}

export function GridsView({ me, spaces, navigate }: FeatureViewProps) {
  const activeSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const [sets, setSets] = useState<QuestionSet[]>([]);
  const [grids, setGrids] = useState<GridSummary[]>([]);
  const { loading, error, loadAll } = useGridLibrary(setGrids, setSets);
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
  const { openWizard } = gridWizard;
  const gridLibraryActions = useGridLibraryActions({
    navigate,
    setGrids,
    setSets,
    setWizardOpen,
    chosenSpaceId,
    selectedFileIds,
    gridWizard,
  });
  const { creatingGrid, handleCreateGrid, handleDeleteGrid, setEditingSet, handleDeleteSet } =
    gridLibraryActions;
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

      <EditQuestionSetDialog activeSpaces={activeSpaces} gridLibraryActions={gridLibraryActions} />
    </Page>
  );
}
