import { CalendarClock } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  api,
  type Division,
  type Playbook,
  type PlaybookRun,
  type ScheduleStatus,
  type Space,
} from "@/lib/api";
import type { DiffRequest } from "../../viewers/diff/diff-types";
import { AdminEmptyState } from "../shared/AdminEmptyState";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import { EMPTY_PLAYBOOK, PAGE_SIZE } from "./playbooks-constants";
import { PlaybookEditorModal } from "./PlaybookEditorModal";
import { isPlaybookPaused } from "./playbooks-helpers";
import { usePlaybookEditor } from "./usePlaybookEditor";
import { PlaybookFilterBar } from "./PlaybookFilterBar";
import { PlaybookList } from "./PlaybookList";

type AdminPlaybooksTabProps = {
  playbooks: Playbook[];
  schedules: ScheduleStatus[];
  divisions: Division[];
  spaces: Space[];
  isPlatform: boolean;
  adminDivisions: string[];
  onChanged: () => void;
  onOpenDiff: (req: DiffRequest) => void;
};
type UsePlaybookCommandsOptions = {
  props: AdminPlaybooksTabProps;
  statusFilter: "all" | "active" | "paused";
  divFilter: string;
  search: string;
  visibleLimit: number;
  setVisibleLimit: Dispatch<SetStateAction<number>>;
};

function usePlaybookCommands({
  props,
  statusFilter,
  divFilter,
  search,
  visibleLimit,
  setVisibleLimit,
}: UsePlaybookCommandsOptions) {
  const { playbooks, schedules, spaces, isPlatform, adminDivisions, onChanged } = props;
  useEffect(() => setVisibleLimit(PAGE_SIZE), [statusFilter, divFilter, search]);
  const scheduleByPlaybook = useMemo(
    () => new Map(schedules.filter((s) => s.playbook_id).map((s) => [s.playbook_id!, s])),
    [schedules],
  );
  const counts = useMemo(() => {
    let active = 0,
      paused = 0;
    for (const pb of playbooks) isPlaybookPaused(pb) ? paused++ : active++;
    return { active, paused, all: playbooks.length };
  }, [playbooks]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return playbooks.filter((pb) => {
      const paused = isPlaybookPaused(pb);
      if ((statusFilter === "active" && paused) || (statusFilter === "paused" && !paused)) return false;
      if (
        divFilter !== "all" &&
        (divFilter === "__firmwide__" ? Boolean(pb.division_id) : pb.division_id !== divFilter)
      )
        return false;
      return !q || [pb.name, pb.slug, pb.description].some((s) => s.toLowerCase().includes(q));
    });
  }, [playbooks, statusFilter, divFilter, search]);
  const shown = filtered.slice(0, visibleLimit);
  const matchingDivSpaces = (divId: string) =>
    spaces.filter((s) => s.kind === "division" && (divId ? s.division_id === divId : !s.division_id));
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Playbook | null>(null);
  const [form, setForm] = useState(EMPTY_PLAYBOOK);

  const playbookEditor = usePlaybookEditor({
    isPlatform,
    adminDivisions,
    onChanged,
    matchingDivSpaces,
    setModalOpen,
    editing,
    setEditing,
    form,
    setForm,
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const runOp = async (id: string, op: () => Promise<unknown>, okMsg: string, errMsg: string) => {
    setBusyId(id);
    try {
      await op();
      toast.success(okMsg);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || errMsg);
    } finally {
      setBusyId(null);
    }
  };
  const [expandedRuns, setExpandedRuns] = useState<Record<string, PlaybookRun[]>>({});
  const [loadingRunsId, setLoadingRunsId] = useState<string | null>(null);
  const toggleRuns = async (pb: Playbook) => {
    if (expandedRuns[pb.playbook_id]) return setExpandedRuns(({ [pb.playbook_id]: _, ...rest }) => rest);
    setLoadingRunsId(pb.playbook_id);
    try {
      const runs = await api.playbookRuns(pb.playbook_id);
      setExpandedRuns((prev) => ({ ...prev, [pb.playbook_id]: runs }));
    } catch (err) {
      toast.error((err as Error).message || "Could not load playbook runs");
    } finally {
      setLoadingRunsId(null);
    }
  };
  return {
    scheduleByPlaybook,
    counts,
    filtered,
    shown,
    matchingDivSpaces,
    modalOpen,
    setModalOpen,
    editing,
    form,
    setForm,
    playbookEditor,
    busyId,
    runOp,
    expandedRuns,
    loadingRunsId,
    toggleRuns,
  };
}

export function AdminPlaybooksTab(props: AdminPlaybooksTabProps) {
  const { divisions, spaces, isPlatform, adminDivisions, onOpenDiff } = props;
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [divFilter, setDivFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const {
    scheduleByPlaybook,
    counts,
    filtered,
    shown,
    matchingDivSpaces,
    modalOpen,
    setModalOpen,
    editing,
    form,
    setForm,
    playbookEditor,
    busyId,
    runOp,
    expandedRuns,
    loadingRunsId,
    toggleRuns,
  } = usePlaybookCommands({ props, statusFilter, divFilter, search, visibleLimit, setVisibleLimit });
  const { openCreate, openEdit, notice, setNotice, saving, savePlaybook } = playbookEditor;
  return (
    <div data-testid="conclave-admin-playbooks-tab" className="flex flex-col gap-3">
      {notice && (
        <AdminAlertBanner tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </AdminAlertBanner>
      )}

      <PlaybookFilterBar
        divisions={divisions}
        isPlatform={isPlatform}
        adminDivisions={adminDivisions}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        divFilter={divFilter}
        setDivFilter={setDivFilter}
        search={search}
        setSearch={setSearch}
        counts={counts}
        openCreate={openCreate}
      />

      {shown.length === 0 ? (
        <AdminEmptyState
          icon={<CalendarClock size={22} />}
          title="No playbooks match these filters"
          description={
            statusFilter === "active" && counts.paused > 0
              ? `${counts.paused} paused playbook(s) are hidden. Switch to Paused or All to inspect them.`
              : "Create an automated playbook to deliver recurring briefs."
          }
        />
      ) : (
        <PlaybookList
          spaces={spaces}
          onOpenDiff={onOpenDiff}
          visibleLimit={visibleLimit}
          setVisibleLimit={setVisibleLimit}
          scheduleByPlaybook={scheduleByPlaybook}
          filtered={filtered}
          shown={shown}
          openEdit={openEdit}
          busyId={busyId}
          runOp={runOp}
          expandedRuns={expandedRuns}
          loadingRunsId={loadingRunsId}
          toggleRuns={toggleRuns}
        />
      )}

      <PlaybookEditorModal
        divisions={divisions}
        isPlatform={isPlatform}
        adminDivisions={adminDivisions}
        matchingDivSpaces={matchingDivSpaces}
        modalOpen={modalOpen}
        setModalOpen={setModalOpen}
        editing={editing}
        form={form}
        setForm={setForm}
        saving={saving}
        savePlaybook={savePlaybook}
      />
    </div>
  );
}
