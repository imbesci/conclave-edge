import { CalendarClock, ChevronDown, ChevronRight, GitCompare, Plus } from "lucide-react";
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
import { cn, dateTime } from "@/lib/utils";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import type { DiffRequest } from "../viewers/DiffDrawer";
import {
  AdminAlertBanner,
  AdminCard,
  AdminCardHeader,
  AdminEmptyState,
  AdminField,
  AdminFieldset,
  AdminFilterBar,
  AdminMetaGrid,
  AdminMetaItem,
  AdminShowMore,
  AdminSubRow,
  AdminToggleChip,
} from "./AdminPrimitives";

const PAGE_SIZE = 30;
const CRON_PRESETS = [
  { label: "Weekdays 7:30am", cron: "30 7 * * 1-5" },
  { label: "Daily 8:00am", cron: "0 8 * * *" },
  { label: "Mondays 9:00am", cron: "0 9 * * 1" },
  { label: "Manual only", cron: "" },
];
const PLAYBOOK_ACCESS: Record<string, string> = {
  researcher: "Search and read",
  analyst: "Sandbox and files",
  lead: "All tools",
  reviewer: "Read only",
};
const isPlaybookPaused = (pb: Playbook) => Boolean(pb.schedule_cron && !pb.schedule_enabled);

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
const EMPTY_PLAYBOOK = {
  name: "",
  slug: "",
  description: "",
  division_id: "",
  space_id: "",
  role: "researcher",
  prompt_template: "",
  allowed_tools: "store1.search, docs.search",
  schedule_cron: "30 7 * * 1-5",
  schedule_timezone: "America/New_York",
  schedule_enabled: true,
  diff_threshold_pct: 5,
};
type UsePlaybookEditorOptions = {
  isPlatform: boolean;
  adminDivisions: string[];
  onChanged: () => void;
  matchingDivSpaces: (divId: string) => Space[];
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: Playbook | null;
  setEditing: Dispatch<SetStateAction<Playbook | null>>;
  form: typeof EMPTY_PLAYBOOK;
  setForm: Dispatch<SetStateAction<typeof EMPTY_PLAYBOOK>>;
};

function usePlaybookEditor({
  isPlatform,
  adminDivisions,
  onChanged,
  matchingDivSpaces,
  setModalOpen,
  editing,
  setEditing,
  form,
  setForm,
}: UsePlaybookEditorOptions) {
  const openCreate = () => {
    setEditing(null);
    const defaultDiv = isPlatform ? "" : (adminDivisions[0] ?? "");
    const compatibleSpace = matchingDivSpaces(defaultDiv)[0]?.space_id ?? "";
    setForm({
      name: "",
      slug: "",
      description: "",
      division_id: defaultDiv,
      space_id: compatibleSpace,
      role: "researcher",
      prompt_template: "",
      allowed_tools: "store1.search, docs.search",
      schedule_cron: compatibleSpace ? "30 7 * * 1-5" : "",
      schedule_timezone: "America/New_York",
      schedule_enabled: Boolean(compatibleSpace),
      diff_threshold_pct: 5,
    });
    setModalOpen(true);
  };
  const openEdit = (pb: Playbook) => {
    setEditing(pb);
    setForm({
      name: pb.name,
      slug: pb.slug,
      description: pb.description || "",
      division_id: pb.division_id ?? "",
      space_id: pb.space_id ?? "",
      role: pb.role || "researcher",
      prompt_template: pb.prompt_template || "",
      allowed_tools: (pb.allowed_tools ?? []).join(", "),
      schedule_cron: pb.schedule_cron ?? "",
      schedule_timezone: pb.schedule_timezone || "America/New_York",
      schedule_enabled: Boolean(pb.schedule_enabled),
      diff_threshold_pct: pb.diff_threshold_pct ?? 5,
    });
    setModalOpen(true);
  };
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savePlaybook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.prompt_template.trim() || saving) return;
    setSaving(true);
    try {
      const slug =
        form.slug.trim() ||
        form.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      await api.createPlaybook({
        name: form.name.trim(),
        slug,
        description: form.description.trim(),
        division_id: form.division_id || null,
        space_id: form.space_id || null,
        role: form.role,
        prompt_template: form.prompt_template.trim(),
        allowed_tools: form.allowed_tools
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        schedule_cron: form.schedule_cron.trim() || null,
        schedule_timezone: form.schedule_timezone.trim() || "UTC",
        schedule_enabled: Boolean(form.schedule_cron.trim()) && form.schedule_enabled,
        diff_threshold_pct: Number.isFinite(Number(form.diff_threshold_pct))
          ? Number(form.diff_threshold_pct)
          : 5,
      });
      const msg = editing
        ? `Playbook saved (v${editing.version + 1})`
        : `Playbook saved (${form.name.trim()})`;
      setNotice(msg);
      toast.success(msg);
      setModalOpen(false);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not save playbook");
    } finally {
      setSaving(false);
    }
  };
  return { openCreate, openEdit, notice, setNotice, saving, savePlaybook };
}

type PlaybookFilterBarProps = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  statusFilter: "active" | "paused" | "all";
  setStatusFilter: Dispatch<SetStateAction<"active" | "paused" | "all">>;
  divFilter: string;
  setDivFilter: Dispatch<SetStateAction<string>>;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  counts: { active: number; paused: number; all: number };
  openCreate: () => void;
};

function PlaybookFilterBar({
  divisions,
  isPlatform,
  adminDivisions,
  statusFilter,
  setStatusFilter,
  divFilter,
  setDivFilter,
  search,
  setSearch,
  counts,
  openCreate,
}: PlaybookFilterBarProps) {
  return (
    <AdminFilterBar
      status={statusFilter}
      onStatusChange={setStatusFilter}
      statusLabel="Filter playbooks by status"
      statusTabs={[
        { id: "active", label: "Active", count: counts.active },
        { id: "paused", label: "Paused", count: counts.paused },
        { id: "all", label: "All", count: counts.all },
      ]}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Search playbooks…"
      searchAriaLabel="Search playbooks"
      filters={
        <select
          className="admin-select-compact"
          aria-label="Filter playbooks by division"
          value={divFilter}
          onChange={(e) => setDivFilter(e.target.value)}
        >
          <option value="all">All divisions</option>
          <option value="__firmwide__">Firmwide only</option>
          {divisions.map((d) => (
            <option key={d.division_id} value={d.division_id}>
              {d.display_name}
            </option>
          ))}
        </select>
      }
      actions={
        (isPlatform || adminDivisions.length > 0) && (
          <Button size="sm" variant="accent" onClick={openCreate}>
            <Plus size={13} /> New playbook
          </Button>
        )
      }
    />
  );
}

type PlaybookListProps = {
  spaces: Space[];
  onOpenDiff: (req: DiffRequest) => void;
  visibleLimit: number;
  setVisibleLimit: Dispatch<SetStateAction<number>>;
  scheduleByPlaybook: Map<string, ScheduleStatus>;
  filtered: Playbook[];
  shown: Playbook[];
  openEdit: (pb: Playbook) => void;
  busyId: string | null;
  runOp: (id: string, op: () => Promise<unknown>, okMsg: string, errMsg: string) => Promise<void>;
  expandedRuns: Record<string, PlaybookRun[]>;
  loadingRunsId: string | null;
  toggleRuns: (pb: Playbook) => Promise<void>;
};

type PlaybookCardHeaderProps = {
  openEdit: (pb: Playbook) => void;
  runOp: (id: string, op: () => Promise<unknown>, okMsg: string, errMsg: string) => Promise<void>;
  loadingRunsId: string | null;
  toggleRuns: (pb: Playbook) => Promise<void>;
  pb: Playbook;
  paused: boolean;
  runs: PlaybookRun[];
  isBusy: boolean;
};

function PlaybookCardHeader({
  openEdit,
  runOp,
  loadingRunsId,
  toggleRuns,
  pb,
  paused,
  runs,
  isBusy,
}: PlaybookCardHeaderProps) {
  return (
    <AdminCardHeader
      title={pb.name}
      badges={
        <>
          <span className={cn("state lbl", !paused && pb.schedule_cron && "is-ok")}>
            {paused ? "Paused" : pb.schedule_cron ? "Scheduled" : "Manual"}
          </span>
          <span className="lbl">
            {[PLAYBOOK_ACCESS[pb.role] ?? pb.role, pb.division_id].filter(Boolean).join(" · ")}
          </span>
        </>
      }
      subtitle={pb.description || undefined}
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={() => void toggleRuns(pb)}>
            {runs ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {loadingRunsId === pb.playbook_id ? "Loading…" : "Runs"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={isBusy}
            onClick={() =>
              void runOp(
                pb.playbook_id,
                () => api.runPlaybook(pb.playbook_id, pb.space_id ?? undefined),
                `Started "${pb.name}"`,
                "Could not start playbook",
              )
            }
          >
            Run now
          </Button>
          {pb.schedule_cron && (
            <>
              <Button
                size="sm"
                variant="ghost"
                disabled={isBusy}
                title="Trigger Temporal schedule immediately"
                onClick={() =>
                  void runOp(
                    pb.playbook_id,
                    () => api.triggerPlaybookSchedule(pb.playbook_id),
                    `Triggered scheduled run for "${pb.name}"`,
                    "Could not trigger schedule",
                  )
                }
              >
                Trigger
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={isBusy}
                onClick={() =>
                  void runOp(
                    pb.playbook_id,
                    () => api.togglePlaybookSchedule(pb.playbook_id, !pb.schedule_enabled),
                    pb.schedule_enabled ? `Paused "${pb.name}"` : `Enabled "${pb.name}"`,
                    "Could not toggle schedule",
                  )
                }
              >
                {pb.schedule_enabled ? "Pause" : "Enable"}
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => openEdit(pb)}>
            Edit
          </Button>
        </>
      }
    />
  );
}

function PlaybookList({
  spaces,
  onOpenDiff,
  visibleLimit,
  setVisibleLimit,
  scheduleByPlaybook,
  filtered,
  shown,
  openEdit,
  busyId,
  runOp,
  expandedRuns,
  loadingRunsId,
  toggleRuns,
}: PlaybookListProps) {
  return (
    <div className="flex flex-col gap-2.5">
      {shown.map((pb) => {
        const paused = isPlaybookPaused(pb);
        const sched = scheduleByPlaybook.get(pb.playbook_id);
        const runs = expandedRuns[pb.playbook_id];
        const isBusy = busyId === pb.playbook_id;
        const spaceName = spaces.find((s) => s.space_id === pb.space_id)?.name ?? pb.space_id;
        return (
          <AdminCard key={pb.playbook_id} paused={paused}>
            <PlaybookCardHeader
              openEdit={openEdit}
              runOp={runOp}
              loadingRunsId={loadingRunsId}
              toggleRuns={toggleRuns}
              pb={pb}
              paused={paused}
              runs={runs}
              isBusy={isBusy}
            />
            <AdminMetaGrid>
              {pb.schedule_cron && (
                <AdminMetaItem label="Schedule">
                  <span className="inline-flex items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 font-mono text-[11.5px] text-[var(--text)]">
                    {pb.schedule_cron} ({pb.schedule_timezone || "UTC"})
                  </span>
                </AdminMetaItem>
              )}
              {spaceName && (
                <AdminMetaItem label="Space">
                  <span>{spaceName}</span>
                </AdminMetaItem>
              )}
              {sched?.next_run_at && (
                <AdminMetaItem label="Next run">
                  <span>{dateTime(sched.next_run_at, pb.schedule_timezone)}</span>
                </AdminMetaItem>
              )}
              {pb.last_run_at && (
                <AdminMetaItem label="Last run">
                  <span>{dateTime(pb.last_run_at)}</span>
                </AdminMetaItem>
              )}
            </AdminMetaGrid>
            {runs && (
              <div className="flex flex-col gap-[7px] border-t border-[var(--line)] pt-2.5">
                {runs.length === 0 ? (
                  <div className="lbl">No recorded runs yet.</div>
                ) : (
                  runs.slice(0, 8).map((r) => (
                    <AdminSubRow key={r.run_id}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            r.status === "done" || r.status === "completed"
                              ? "success"
                              : r.status === "failed"
                                ? "destructive"
                                : "accent"
                          }
                        >
                          {r.status}
                        </Badge>
                        <span className="lbl">{r.trigger_kind}</span>
                        <span className="lbl">{dateTime(r.started_at)}</span>
                        {r.material_change && <Badge variant="warning">Material change</Badge>}
                      </div>
                      {r.previous_run_id && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            onOpenDiff({
                              kind: "playbook_runs",
                              playbookId: pb.playbook_id,
                              leftRunId: r.previous_run_id!,
                              rightRunId: r.run_id,
                            })
                          }
                        >
                          <GitCompare size={12} /> Compare diff
                        </Button>
                      )}
                    </AdminSubRow>
                  ))
                )}
              </div>
            )}
          </AdminCard>
        );
      })}
      <AdminShowMore
        remaining={filtered.length - visibleLimit}
        onMore={() => setVisibleLimit((n) => n + PAGE_SIZE)}
      />
    </div>
  );
}

type PlaybookEditorModalProps = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  matchingDivSpaces: (divId: string) => Space[];
  modalOpen: boolean;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: Playbook | null;
  form: typeof EMPTY_PLAYBOOK;
  setForm: Dispatch<SetStateAction<typeof EMPTY_PLAYBOOK>>;
  saving: boolean;
  savePlaybook: (e: React.FormEvent) => Promise<void>;
};

type PlaybookScopeFieldsProps = {
  divisions: Division[];
  isPlatform: boolean;
  adminDivisions: string[];
  matchingDivSpaces: (divId: string) => Space[];
  form: typeof EMPTY_PLAYBOOK;
  setForm: Dispatch<SetStateAction<typeof EMPTY_PLAYBOOK>>;
};

function PlaybookScopeFields({
  divisions,
  isPlatform,
  adminDivisions,
  matchingDivSpaces,
  form,
  setForm,
}: PlaybookScopeFieldsProps) {
  return (
    <div className="form-row-3">
      <AdminField label="Division">
        <select
          value={form.division_id}
          onChange={(e) => {
            const nextDiv = e.target.value;
            setForm((f) => {
              const compatible = matchingDivSpaces(nextDiv);
              const nextSp = compatible.some((s) => s.space_id === f.space_id)
                ? f.space_id
                : (compatible[0]?.space_id ?? "");
              return {
                ...f,
                division_id: nextDiv,
                space_id: nextSp,
                schedule_cron: nextSp ? f.schedule_cron : "",
                schedule_enabled: nextSp ? f.schedule_enabled : false,
              };
            });
          }}
        >
          {isPlatform && <option value="">Firmwide</option>}
          {divisions
            .filter((d) => isPlatform || adminDivisions.includes(d.division_id))
            .map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.display_name}
              </option>
            ))}
        </select>
      </AdminField>
      <AdminField label="Delivery space">
        <select value={form.space_id} onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}>
          <option value="">None / choose at run time</option>
          {matchingDivSpaces(form.division_id).map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
      </AdminField>
      <AdminField label="What the agent may use">
        <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
          <option value="researcher">Search and read</option>
          <option value="analyst">Sandbox and this room's files</option>
          <option value="lead">All tools</option>
          <option value="reviewer">Read only, to check work</option>
        </select>
      </AdminField>
    </div>
  );
}

function PlaybookEditorModal({
  divisions,
  isPlatform,
  adminDivisions,
  matchingDivSpaces,
  modalOpen,
  setModalOpen,
  editing,
  form,
  setForm,
  saving,
  savePlaybook,
}: PlaybookEditorModalProps) {
  return (
    <Modal
      open={modalOpen}
      onOpenChange={setModalOpen}
      portal={false}
      className="admin-modal"
      title={editing ? `Edit Playbook (creates v${editing.version + 1})` : "New Scheduled Playbook"}
      ariaLabel="Playbook editor"
      formId="playbook-editor-form"
      onSubmit={(e) => void savePlaybook(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : "Save playbook"}
          </Button>
        </>
      }
    >
      <div className="form-row-2">
        <AdminField label="Name *">
          <input
            required
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Morning Brief"
          />
        </AdminField>
        <AdminField label="Slug">
          <input
            value={form.slug}
            onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
            placeholder="morning-brief"
          />
        </AdminField>
      </div>
      <AdminField label="Description">
        <input
          value={form.description}
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
        />
      </AdminField>
      <PlaybookScopeFields
        divisions={divisions}
        isPlatform={isPlatform}
        adminDivisions={adminDivisions}
        matchingDivSpaces={matchingDivSpaces}
        form={form}
        setForm={setForm}
      />
      <AdminFieldset title="Schedule & Diff Alerting">
        <div className="flex flex-wrap gap-[5px]">
          {CRON_PRESETS.map((pr) => (
            <AdminToggleChip
              key={pr.label}
              selected={form.schedule_cron === pr.cron}
              onClick={() =>
                setForm((f) => ({ ...f, schedule_cron: pr.cron, schedule_enabled: Boolean(pr.cron) }))
              }
            >
              {pr.label}
            </AdminToggleChip>
          ))}
        </div>
        <div className="form-row-3">
          <AdminField label="Cron expression">
            <input
              value={form.schedule_cron}
              onChange={(e) => setForm((f) => ({ ...f, schedule_cron: e.target.value }))}
              placeholder="30 7 * * 1-5"
            />
          </AdminField>
          <AdminField label="Timezone">
            <input
              value={form.schedule_timezone}
              onChange={(e) => setForm((f) => ({ ...f, schedule_timezone: e.target.value }))}
            />
          </AdminField>
          <AdminField label="Alert threshold (%)">
            <input
              type="number"
              min={0}
              max={100}
              value={form.diff_threshold_pct}
              onChange={(e) => setForm((f) => ({ ...f, diff_threshold_pct: Number(e.target.value) || 0 }))}
            />
          </AdminField>
        </div>
      </AdminFieldset>
      <AdminField label="Prompt template *">
        <textarea
          className="field-area"
          rows={4}
          required
          value={form.prompt_template}
          onChange={(e) => setForm((f) => ({ ...f, prompt_template: e.target.value }))}
          placeholder="Summarize overnight rating changes, spreads, and top movers…"
        />
      </AdminField>
      <AdminField label="Allowed tools (comma-separated)">
        <input
          value={form.allowed_tools}
          onChange={(e) => setForm((f) => ({ ...f, allowed_tools: e.target.value }))}
        />
      </AdminField>
    </Modal>
  );
}

export function AdminPlaybooksTab({
  playbooks,
  schedules,
  divisions,
  spaces,
  isPlatform,
  adminDivisions,
  onChanged,
  onOpenDiff,
}: AdminPlaybooksTabProps) {
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [divFilter, setDivFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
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

  const { openCreate, openEdit, notice, setNotice, saving, savePlaybook } = usePlaybookEditor({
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
