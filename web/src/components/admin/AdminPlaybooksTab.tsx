import {
  CalendarClock,
  ChevronDown,
  ChevronRight,
  GitCompare,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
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
import { Badge, Button } from "../ui/primitives";
import type { DiffRequest } from "../viewers/DiffDrawer";

const PAGE_SIZE = 30;

const CRON_PRESETS = [
  { label: "Weekdays 7:30am", cron: "30 7 * * 1-5" },
  { label: "Daily 8:00am", cron: "0 8 * * *" },
  { label: "Mondays 9:00am", cron: "0 9 * * 1" },
  { label: "Manual only", cron: "" },
];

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

function isPlaybookPaused(pb: Playbook): boolean {
  return Boolean(pb.schedule_cron && !pb.schedule_enabled);
}

const PLAYBOOK_ACCESS: Record<string, string> = {
  researcher: "Search and read",
  analyst: "Sandbox and files",
  lead: "All tools",
  reviewer: "Read only",
};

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
  const [busyId, setBusyId] = useState<string | null>(null);

  // Expanded run history per playbook
  const [expandedRuns, setExpandedRuns] = useState<Record<string, PlaybookRun[]>>({});
  const [loadingRunsId, setLoadingRunsId] = useState<string | null>(null);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Playbook | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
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
  });

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [statusFilter, divFilter, search]);

  const scheduleByPlaybook = useMemo(() => {
    const map = new Map<string, ScheduleStatus>();
    for (const s of schedules) {
      if (s.playbook_id) map.set(s.playbook_id, s);
    }
    return map;
  }, [schedules]);

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    for (const pb of playbooks) {
      if (isPlaybookPaused(pb)) paused++;
      else active++;
    }
    return { active, paused, all: playbooks.length };
  }, [playbooks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return playbooks.filter((pb) => {
      const paused = isPlaybookPaused(pb);
      if (statusFilter === "active" && paused) return false;
      if (statusFilter === "paused" && !paused) return false;
      if (divFilter !== "all") {
        if (divFilter === "__firmwide__") {
          if (pb.division_id) return false;
        } else if (pb.division_id !== divFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        pb.name.toLowerCase().includes(q) ||
        pb.slug.toLowerCase().includes(q) ||
        pb.description.toLowerCase().includes(q)
      );
    });
  }, [playbooks, statusFilter, divFilter, search]);

  const shown = filtered.slice(0, visibleLimit);

  const openCreate = () => {
    setEditing(null);
    // MEDIUM-2: dual platform+division admin keeps "" ("Firmwide") as default
    const defaultDiv = isPlatform ? "" : adminDivisions[0] ?? "";
    const compatibleSpace =
      spaces.find(
        (s) =>
          s.kind === "division" &&
          (defaultDiv ? s.division_id === defaultDiv : !s.division_id),
      )?.space_id ?? "";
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

  const toggleSchedule = async (pb: Playbook) => {
    setBusyId(pb.playbook_id);
    try {
      await api.togglePlaybookSchedule(pb.playbook_id, !pb.schedule_enabled);
      toast.success(pb.schedule_enabled ? `Paused "${pb.name}"` : `Enabled "${pb.name}"`);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not toggle schedule");
    } finally {
      setBusyId(null);
    }
  };

  const triggerSchedule = async (pb: Playbook) => {
    setBusyId(pb.playbook_id);
    try {
      await api.triggerPlaybookSchedule(pb.playbook_id);
      toast.success(`Triggered scheduled run for "${pb.name}"`);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not trigger schedule");
    } finally {
      setBusyId(null);
    }
  };

  const runNow = async (pb: Playbook) => {
    setBusyId(pb.playbook_id);
    try {
      await api.runPlaybook(pb.playbook_id, pb.space_id ?? undefined);
      toast.success(`Started "${pb.name}"`);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not start playbook");
    } finally {
      setBusyId(null);
    }
  };

  const toggleRuns = async (pb: Playbook) => {
    if (expandedRuns[pb.playbook_id]) {
      setExpandedRuns((prev) => {
        const next = { ...prev };
        delete next[pb.playbook_id];
        return next;
      });
      return;
    }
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
    <div
      data-testid="conclave-admin-playbooks-tab"
      style={{ display: "flex", flexDirection: "column", gap: 12 }}
    >
      {notice && (
        <div className="admin-notice-bar">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}
      <div className="admin-toolbar">
        <div className="admin-seg" role="tablist" aria-label="Filter playbooks by status">
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "active" && "is-active")}
            onClick={() => setStatusFilter("active")}
          >
            Active <span className="admin-tab-count">{counts.active}</span>
          </button>
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "paused" && "is-active")}
            onClick={() => setStatusFilter("paused")}
          >
            Paused <span className="admin-tab-count">{counts.paused}</span>
          </button>
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "all" && "is-active")}
            onClick={() => setStatusFilter("all")}
          >
            All <span className="admin-tab-count">{counts.all}</span>
          </button>
        </div>

        <div className="admin-search-wrap">
          <Search
            size={13}
            className="nav-search-icon"
            style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", color: "var(--muted-text)" }}
          />
          <input
            className="admin-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search playbooks…"
            aria-label="Search playbooks"
          />
          {search && (
            <button
              type="button"
              className="admin-search-clear"
              onClick={() => setSearch("")}
            >
              <X size={12} />
            </button>
          )}
        </div>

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

        <div className="admin-toolbar-actions">
          {(isPlatform || adminDivisions.length > 0) && (
            <Button size="sm" variant="accent" onClick={openCreate}>
              <Plus size={13} /> New playbook
            </Button>
          )}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="admin-empty">
          <CalendarClock size={22} />
          <strong>No playbooks match these filters</strong>
          <span className="lbl">
            {statusFilter === "active" && counts.paused > 0
              ? `${counts.paused} paused playbook(s) are hidden. Switch to Paused or All to inspect them.`
              : "Create an automated playbook to deliver recurring briefs."}
          </span>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((pb) => {
            const paused = isPlaybookPaused(pb);
            const sched = scheduleByPlaybook.get(pb.playbook_id);
            const runs = expandedRuns[pb.playbook_id];
            const isBusy = busyId === pb.playbook_id;
            const spaceName =
              spaces.find((s) => s.space_id === pb.space_id)?.name ?? pb.space_id;

            return (
              <article
                key={pb.playbook_id}
                className={cn("policy-card", paused && "is-paused")}
              >
                <div className="policy-card-head">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="policy-title-row">
                      <span className="policy-title">{pb.name}</span>
                      <Badge variant={paused ? "secondary" : pb.schedule_cron ? "success" : "accent"}>
                        {paused ? "Paused" : pb.schedule_cron ? "Scheduled" : "Manual"}
                      </Badge>
                      <Badge variant="outline">v{pb.version}</Badge>
                      <Badge variant="outline">{PLAYBOOK_ACCESS[pb.role] ?? pb.role}</Badge>
                      {pb.division_id && <Badge variant="outline">{pb.division_id}</Badge>}
                    </div>
                    {pb.description && (
                      <div className="lbl" style={{ marginTop: 4 }}>
                        {pb.description}
                      </div>
                    )}
                  </div>

                  <div className="policy-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void toggleRuns(pb)}
                    >
                      {runs ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      {loadingRunsId === pb.playbook_id ? "Loading…" : "Runs"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => void runNow(pb)}
                    >
                      <Sparkles size={12} /> Run now
                    </Button>
                    {pb.schedule_cron && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          title="Trigger Temporal schedule immediately"
                          onClick={() => void triggerSchedule(pb)}
                        >
                          <Zap size={12} /> Trigger
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void toggleSchedule(pb)}
                        >
                          {pb.schedule_enabled ? <Pause size={12} /> : <Play size={12} />}
                          {pb.schedule_enabled ? "Pause" : "Enable"}
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => openEdit(pb)}>
                      <Pencil size={12} /> Edit
                    </Button>
                  </div>
                </div>

                <div className="policy-meta-grid">
                  {pb.schedule_cron && (
                    <div className="policy-kv">
                      <span className="policy-k">Cron</span>
                      <span className="tool-tag">
                        {pb.schedule_cron} ({pb.schedule_timezone || "UTC"})
                      </span>
                    </div>
                  )}
                  {spaceName && (
                    <div className="policy-kv">
                      <span className="policy-k">Space</span>
                      <span>{spaceName}</span>
                    </div>
                  )}
                  {sched?.next_run_at && (
                    <div className="policy-kv">
                      <span className="policy-k">Next run</span>
                      <span>{dateTime(sched.next_run_at, pb.schedule_timezone)}</span>
                    </div>
                  )}
                  {pb.last_run_at && (
                    <div className="policy-kv">
                      <span className="policy-k">Last run</span>
                      <span>{dateTime(pb.last_run_at)}</span>
                    </div>
                  )}
                </div>

                {runs && (
                  <div className="admin-sublist">
                    {runs.length === 0 ? (
                      <div className="lbl">No recorded runs yet.</div>
                    ) : (
                      runs.slice(0, 8).map((r) => (
                        <div key={r.run_id} className="admin-subrow">
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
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
                            {r.material_change && (
                              <Badge variant="warning">Material change</Badge>
                            )}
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
                        </div>
                      ))
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {filtered.length > visibleLimit && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 4 }}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
              >
                Show more ({filtered.length - visibleLimit} remaining)
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit modal */}
      {modalOpen && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Playbook editor"
          onClick={() => setModalOpen(false)}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>
                {editing ? `Edit Playbook (creates v${editing.version + 1})` : "New Scheduled Playbook"}
              </h2>
              <Button size="icon" variant="ghost" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <form
              id="playbook-editor-form"
              className="admin-modal-body"
              onSubmit={(e) => void savePlaybook(e)}
            >
              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Name *</span>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Morning Brief"
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Slug</span>
                  <input
                    value={form.slug}
                    onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
                    placeholder="morning-brief"
                  />
                </label>
              </div>

              <label className="form-field">
                <span className="lbl">Description</span>
                <input
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                />
              </label>

              <div className="form-row-3">
                <label className="form-field">
                  <span className="lbl">Division</span>
                  <select
                    value={form.division_id}
                    onChange={(e) => {
                      const nextDiv = e.target.value;
                      setForm((f) => {
                        const curSp = spaces.find((s) => s.space_id === f.space_id);
                        const curCompatible = Boolean(
                          curSp &&
                            curSp.kind === "division" &&
                            (nextDiv ? curSp.division_id === nextDiv : !curSp.division_id),
                        );
                        const nextSp = curCompatible
                          ? f.space_id
                          : (spaces.find(
                              (s) =>
                                s.kind === "division" &&
                                (nextDiv ? s.division_id === nextDiv : !s.division_id),
                            )?.space_id ?? "");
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
                </label>
                <label className="form-field">
                  <span className="lbl">Delivery space</span>
                  <select
                    value={form.space_id}
                    onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}
                  >
                    <option value="">None / choose at run time</option>
                    {spaces
                      .filter(
                        (s) =>
                          s.kind === "division" &&
                          (form.division_id ? s.division_id === form.division_id : !s.division_id),
                      )
                      .map((s) => (
                        <option key={s.space_id} value={s.space_id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="form-field">
                  <span className="lbl">What the agent may use</span>
                  <select
                    value={form.role}
                    onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                  >
                    <option value="researcher">Search and read</option>
                    <option value="analyst">Sandbox and this room's files</option>
                    <option value="lead">All tools</option>
                    <option value="reviewer">Read only, to check work</option>
                  </select>
                </label>
              </div>

              <div className="admin-fieldset">
                <div className="admin-fieldset-title">Schedule &amp; Diff Alerting</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {CRON_PRESETS.map((pr) => (
                    <button
                      key={pr.label}
                      type="button"
                      className={cn(
                        "toggle-chip",
                        form.schedule_cron === pr.cron && "is-selected",
                      )}
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          schedule_cron: pr.cron,
                          schedule_enabled: Boolean(pr.cron),
                        }))
                      }
                    >
                      {pr.label}
                    </button>
                  ))}
                </div>
                <div className="form-row-3">
                  <label className="form-field">
                    <span className="lbl">Cron expression</span>
                    <input
                      value={form.schedule_cron}
                      onChange={(e) => setForm((f) => ({ ...f, schedule_cron: e.target.value }))}
                      placeholder="30 7 * * 1-5"
                    />
                  </label>
                  <label className="form-field">
                    <span className="lbl">Timezone</span>
                    <input
                      value={form.schedule_timezone}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, schedule_timezone: e.target.value }))
                      }
                    />
                  </label>
                  <label className="form-field">
                    <span className="lbl">Alert threshold (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.diff_threshold_pct}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          diff_threshold_pct: Number(e.target.value) || 0,
                        }))
                      }
                    />
                  </label>
                </div>
              </div>

              <label className="form-field">
                <span className="lbl">Prompt template *</span>
                <textarea
                  className="field-area"
                  rows={4}
                  required
                  value={form.prompt_template}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, prompt_template: e.target.value }))
                  }
                  placeholder="Summarize overnight rating changes, spreads, and top movers…"
                />
              </label>

              <label className="form-field">
                <span className="lbl">Allowed tools (comma-separated)</span>
                <input
                  value={form.allowed_tools}
                  onChange={(e) => setForm((f) => ({ ...f, allowed_tools: e.target.value }))}
                />
              </label>
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="playbook-editor-form"
                variant="accent"
                disabled={saving}
              >
                {saving ? "Saving…" : "Save playbook"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
