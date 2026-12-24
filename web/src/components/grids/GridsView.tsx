import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  FileText,
  FolderPlus,
  Hash,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  User,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type Person, type Space } from "@/lib/api";
import type { FeatureViewProps } from "@/lib/features";
import {
  gridsApi,
  type GridQuestion,
  type GridSummary,
  type QuestionSet,
  type RoomFileItem,
} from "@/lib/grids";
import { cn, dateTime, formatBytes } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { BulkUploader } from "./BulkUploader";
import { QuestionListBuilder } from "./QuestionEditor";
import "./grids.css";

function SpaceIcon({ kind }: { kind: Space["kind"] }) {
  if (kind === "division") return <Hash size={12} />;
  if (kind === "private") return <Lock size={12} />;
  return <User size={12} />;
}

function FileStateBadge({ file }: { file: RoomFileItem }) {
  if (file.text_state === "waiting") return <Badge variant="secondary">Waiting</Badge>;
  if (file.text_state === "reading") {
    return (
      <Badge variant="accent">
        <Loader2 size={10} className="animate-spin" />
        Reading{file.pages_read ? ` p. ${file.pages_read}` : "…"}
      </Badge>
    );
  }
  if (file.text_state === "no_text") return <Badge variant="warning">Scan (no text)</Badge>;
  if (file.text_state === "failed") return <Badge variant="destructive">Couldn&apos;t read</Badge>;
  return <Badge variant="success">Ready</Badge>;
}

export function GridsView({ me, spaces, navigate }: FeatureViewProps) {
  const [tab, setTab] = useState<"grids" | "sets">("grids");
  const [grids, setGrids] = useState<GridSummary[]>([]);
  const [sets, setSets] = useState<QuestionSet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [spaceFilter, setSpaceFilter] = useState("");

  // New data room wizard state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [roomMode, setRoomMode] = useState<"existing" | "new">("existing");
  const [chosenSpaceId, setChosenSpaceId] = useState("");
  const [newRoomName, setNewRoomName] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [peopleList, setPeopleList] = useState<Person[]>([]);
  const [newRoomMembers, setNewRoomMembers] = useState<string[]>([]);
  const [creatingRoom, setCreatingRoom] = useState(false);

  const [roomFiles, setRoomFiles] = useState<RoomFileItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);

  const [gridTitle, setGridTitle] = useState("");
  const [wizardQuestions, setWizardQuestions] = useState<GridQuestion[]>([]);
  const [wizardSetIds, setWizardSetIds] = useState<string[]>([]);
  const [creatingGrid, setCreatingGrid] = useState(false);

  // Question set editor modal
  const [editingSet, setEditingSet] = useState<{
    setId: string | null;
    name: string;
    description: string;
    spaceId: string;
    questions: GridQuestion[];
  } | null>(null);
  const [savingSet, setSavingSet] = useState(false);

  const activeSpaces = useMemo(
    () => spaces.filter((s) => s.member && !s.archived_at),
    [spaces],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [gList, sList] = await Promise.all([
        gridsApi.listGrids(),
        gridsApi.listQuestionSets(),
      ]);
      setGrids(gList);
      setSets(sList);
      setLoading(false);
    } catch (err) {
      setLoading(false);
      setError((err as Error).message || "Could not load data rooms.");
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Escape closes modals
  useEffect(() => {
    if (!wizardOpen && !editingSet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editingSet) setEditingSet(null);
        else if (wizardOpen) setWizardOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wizardOpen, editingSet]);

  // Load room files for step 2 of wizard + poll while any file is reading
  const refreshWizardFiles = useCallback(async (sid: string) => {
    if (!sid) return;
    setLoadingFiles(true);
    try {
      const res = await gridsApi.listRoomFiles(sid, { usable: true, limit: 200 });
      setRoomFiles(res.files);
    } catch {
      /* ignore transient */
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    if (!wizardOpen || wizardStep !== 2 || !chosenSpaceId) return;
    void refreshWizardFiles(chosenSpaceId);
  }, [wizardOpen, wizardStep, chosenSpaceId, refreshWizardFiles]);

  useEffect(() => {
    if (!wizardOpen || wizardStep !== 2 || !chosenSpaceId) return;
    const stillReading = roomFiles.some((f) => f.text_state === "waiting" || f.text_state === "reading");
    if (!stillReading) return;
    const t = window.setInterval(() => void refreshWizardFiles(chosenSpaceId), 2500);
    return () => window.clearInterval(t);
  }, [wizardOpen, wizardStep, chosenSpaceId, roomFiles, refreshWizardFiles]);

  // Load directory people when creating a new private room
  useEffect(() => {
    if (!wizardOpen || roomMode !== "new") return;
    void api
      .people(memberSearch)
      .then((res) => setPeopleList(res.filter((p) => p.principal_id !== me.principal_id)))
      .catch(() => undefined);
  }, [wizardOpen, roomMode, memberSearch, me.principal_id]);

  const openWizard = () => {
    const defaultSpace = activeSpaces.find((s) => s.kind === "private") ?? activeSpaces[0];
    setRoomMode(defaultSpace ? "existing" : "new");
    setChosenSpaceId(defaultSpace?.space_id ?? "");
    setNewRoomName("");
    setNewRoomMembers([]);
    setRoomFiles([]);
    setSelectedFileIds([]);
    setGridTitle("");
    setWizardQuestions([]);
    setWizardSetIds([]);
    setWizardStep(1);
    setWizardOpen(true);
  };

  const handleWizardStep1Next = async () => {
    if (roomMode === "new") {
      const trimmed = newRoomName.trim();
      if (!trimmed) {
        toast.error("Enter a name for the new data room.");
        return;
      }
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
    if (!chosenSpaceId) {
      toast.error("Choose a space first.");
      return;
    }
    const sp = activeSpaces.find((s) => s.space_id === chosenSpaceId);
    if (!gridTitle.trim() && sp) setGridTitle(`${sp.name} — Review`);
    setWizardStep(2);
  };

  const applyQuestionSetToWizard = (s: QuestionSet) => {
    const existingTitles = new Set(wizardQuestions.map((q) => q.title.toLowerCase()));
    const toAdd = s.questions.filter((q) => !existingTitles.has(q.title.toLowerCase()));
    const combined = [...wizardQuestions, ...toAdd].slice(0, 40);
    setWizardQuestions(combined);
    if (!s.starter && !wizardSetIds.includes(s.set_id)) {
      setWizardSetIds((prev) => [...prev, s.set_id].slice(0, 10));
    }
    toast.success(`Added ${toAdd.length} question${toAdd.length === 1 ? "" : "s"} from “${s.name}”`);
  };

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
    if (!window.confirm(`Delete review grid “${g.title}”? The files stay in ${g.space_name}.`)) return;
    try {
      await gridsApi.deleteGrid(g.grid_id);
      setGrids((prev) => prev.filter((x) => x.grid_id !== g.grid_id));
      toast.success("Review grid deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete review grid");
    }
  };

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
      const updated = await gridsApi.listQuestionSets();
      setSets(updated);
    } catch (err) {
      toast.error((err as Error).message || "Could not save question set");
    } finally {
      setSavingSet(false);
    }
  };

  const handleDeleteSet = async (s: QuestionSet) => {
    if (!window.confirm(`Delete question set “${s.name}”?`)) return;
    try {
      await gridsApi.deleteQuestionSet(s.set_id);
      setSets((prev) => prev.filter((x) => x.set_id !== s.set_id));
      toast.success("Question set deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete question set");
    }
  };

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

  return (
    <div className="grids-page">
      <div className="grids-scroll">
        <div className="grids-inner">
          <header className="grids-head">
            <div>
              <h1>Data rooms</h1>
              <p>Load deal files into a room and ask the same questions of every document, with cited answers.</p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {tab === "sets" && (
                <Button
                  variant="outline"
                  onClick={() =>
                    setEditingSet({
                      setId: null,
                      name: "",
                      description: "",
                      spaceId: "",
                      questions: [],
                    })
                  }
                >
                  <Plus size={14} /> New question set
                </Button>
              )}
              <Button variant="accent" onClick={openWizard}>
                <FolderPlus size={14} /> New data room
              </Button>
            </div>
          </header>

          <div className="grids-controls">
            <div className="tab-strip compact" role="tablist" aria-label="Data rooms sections">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "grids"}
                className={cn(tab === "grids" && "on")}
                onClick={() => setTab("grids")}
              >
                <Table2 size={13} /> Review grids ({grids.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "sets"}
                className={cn(tab === "sets" && "on")}
                onClick={() => setTab("sets")}
              >
                <Bookmark size={13} /> Question sets ({sets.length})
              </button>
            </div>

            {tab === "grids" && (
              <div className="grids-search-row" style={{ justifyContent: "flex-end" }}>
                <div className="grids-input-wrap">
                  <Search size={13} />
                  <input
                    className="grids-input with-icon"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter review grids…"
                    aria-label="Filter review grids"
                  />
                </div>
                <select
                  className="grids-select"
                  style={{ maxWidth: "min(240px, 100%)", minWidth: 0 }}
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
            )}
          </div>

          {error && (
            <div className="alert-box" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <span>{error}</span>
              <Button size="sm" variant="outline" onClick={() => void loadAll()}>
                <RefreshCw size={12} /> Try again
              </Button>
            </div>
          )}

          {loading ? (
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, padding: "24px 0" }}>
              <Loader2 size={15} className="animate-spin" /> Loading data rooms…
            </div>
          ) : tab === "grids" ? (
            filteredGrids.length === 0 ? (
              <div className="grids-empty">
                <Table2 size={28} style={{ color: "var(--muted-text)" }} />
                <h2>{grids.length === 0 ? "No review grids yet" : "No matching review grids"}</h2>
                <p>
                  {grids.length === 0
                    ? "Start a data room to bulk-upload credit agreements, NDAs, financial statements or leases and compare answers across every file."
                    : "Try clearing your search or choosing another space."}
                </p>
                {grids.length === 0 && (
                  <Button variant="accent" onClick={openWizard}>
                    <FolderPlus size={14} /> New data room
                  </Button>
                )}
              </div>
            ) : (
              <div className="grids-list">
                {filteredGrids.map((g) => {
                  const pct = g.files > 0 ? Math.round((g.files_done / g.files) * 100) : 100;
                  const isDone = g.open === 0 && g.files > 0;
                  return (
                    <div
                      key={g.grid_id}
                      role="button"
                      tabIndex={0}
                      className="grid-card"
                      onClick={() => navigate({ view: "grid", gridId: g.grid_id })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          navigate({ view: "grid", gridId: g.grid_id });
                        }
                      }}
                    >
                      <div className="grid-card-top">
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="grid-card-title" title={g.title}>
                            {g.title}
                          </div>
                          <div className="grid-card-meta" style={{ marginTop: 3 }}>
                            <Badge variant="outline" className="max-w-full" title={g.space_name}>
                              <SpaceIcon kind={g.space_kind} />
                              <span className="truncate" style={{ maxWidth: "min(160px, 55vw)" }}>
                                {g.space_name}
                              </span>
                            </Badge>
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

                      <div className="grid-progress-track">
                        <div className={cn("grid-progress-fill", isDone && "done")} style={{ width: `${pct}%` }} />
                      </div>

                      <div className="grid-card-stats">
                        <span>
                          {g.files === 0
                            ? "No files yet"
                            : g.open > 0
                              ? `${g.files_done.toLocaleString()} of ${g.files.toLocaleString()} files done`
                              : `${g.files.toLocaleString()} ${g.files === 1 ? "file" : "files"} reviewed`}
                        </span>
                        <div style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                          {g.flagged > 0 && <span className="grid-stat-flag">{g.flagged} flagged</span>}
                          {g.files_failed > 0 && <span className="grid-stat-err">{g.files_failed} failed</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--muted-text)" }}>
                  Saved question sets ({savedSets.length})
                </div>
                {savedSets.length === 0 ? (
                  <div className="lbl">
                    You haven&apos;t saved any question sets yet. Create one here or save columns from any review grid.
                  </div>
                ) : (
                  <div className="grids-list">
                    {savedSets.map((s) => (
                      <div key={s.set_id} className="q-set-card">
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <strong style={{ fontSize: 14, overflowWrap: "anywhere" }}>{s.name}</strong>
                            <div className="grid-card-meta" style={{ marginTop: 3 }}>
                              <Badge variant="outline">{s.questions.length} questions</Badge>
                              <Badge variant="secondary" className="max-w-full" title={s.space_name || undefined}>
                                <span className="truncate" style={{ maxWidth: "min(200px, 60vw)" }}>
                                  {s.space_name ? `Shared · ${s.space_name}` : "Private to you"}
                                </span>
                              </Badge>
                            </div>
                          </div>
                          <div style={{ display: "inline-flex", gap: 2, flexShrink: 0 }}>
                            {s.mine ? (
                              <>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  title="Edit question set"
                                  aria-label={`Edit ${s.name}`}
                                  onClick={() =>
                                    setEditingSet({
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
                                  onClick={() => void handleDeleteSet(s)}
                                >
                                  <Trash2 size={13} />
                                </Button>
                              </>
                            ) : (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setEditingSet({
                                    setId: null,
                                    name: `${s.name} (copy)`,
                                    description: s.description,
                                    spaceId: "",
                                    questions: s.questions,
                                  })
                                }
                              >
                                <Copy size={12} /> Copy
                              </Button>
                            )}
                          </div>
                        </div>
                        {s.description && <div className="lbl">{s.description}</div>}
                        <div className="lbl" style={{ fontSize: 11.5 }}>
                          {s.questions
                            .slice(0, 6)
                            .map((q) => q.title)
                            .join(" · ")}
                          {s.questions.length > 6 ? ` · +${s.questions.length - 6} more` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--muted-text)" }}>
                  Starter question sets
                </div>
                <div className="grids-list">
                  {starterSets.map((s) => (
                    <div key={s.set_id} className="q-set-card">
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ fontSize: 14 }}>{s.name}</strong>
                          <div className="grid-card-meta" style={{ marginTop: 3 }}>
                            <Badge variant="outline">{s.questions.length} questions</Badge>
                            <Badge variant="accent">Starter</Badge>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setEditingSet({
                              setId: null,
                              name: `${s.name} (custom)`,
                              description: s.description,
                              spaceId: "",
                              questions: s.questions,
                            })
                          }
                        >
                          <Copy size={12} /> Customize
                        </Button>
                      </div>
                      <div className="lbl">{s.description}</div>
                      <div className="lbl" style={{ fontSize: 11.5 }}>
                        {s.questions
                          .slice(0, 6)
                          .map((q) => q.title)
                          .join(" · ")}
                        {s.questions.length > 6 ? ` · +${s.questions.length - 6} more` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {/* New Data Room / Review Grid Wizard */}
      {wizardOpen && (
        <div
          className="grids-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="New data room"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWizardOpen(false);
          }}
        >
          <div className="grids-modal">
            <div className="grids-modal-head">
              <div>
                <h2>New data room</h2>
                <div className="wizard-steps" style={{ marginTop: 8 }}>
                  {[
                    { n: 1 as const, label: "1. Choose space" },
                    { n: 2 as const, label: "2. Load files" },
                    { n: 3 as const, label: "3. Questions" },
                  ].map((st) => (
                    <button
                      key={st.n}
                      type="button"
                      className={cn(
                        "wizard-step",
                        wizardStep === st.n && "active",
                        wizardStep > st.n && "done",
                      )}
                      disabled={st.n > 1 && !chosenSpaceId}
                      onClick={() => setWizardStep(st.n)}
                    >
                      {wizardStep > st.n && <Check size={12} />}
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setWizardOpen(false)}>
                <X size={15} />
              </Button>
            </div>

            <div className="grids-modal-body">
              {wizardStep === 1 && (
                <>
                  <div className="tab-strip compact" style={{ alignSelf: "flex-start" }}>
                    <button
                      type="button"
                      className={cn(roomMode === "existing" && "on")}
                      onClick={() => setRoomMode("existing")}
                    >
                      Use an existing space
                    </button>
                    <button
                      type="button"
                      className={cn(roomMode === "new" && "on")}
                      onClick={() => setRoomMode("new")}
                    >
                      Create a new private room
                    </button>
                  </div>

                  {roomMode === "existing" ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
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
                            {s.name} ({s.kind === "division" ? "Division" : s.kind === "private" ? "Private room" : "Personal"})
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      <div>
                        <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                          Private room name
                        </label>
                        <input
                          className="grids-input"
                          value={newRoomName}
                          maxLength={120}
                          placeholder="e.g. Project Falcon Data Room"
                          onChange={(e) => setNewRoomName(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                          Invite colleagues now (optional — adding people before uploading lets them see every file)
                        </label>
                        <input
                          className="grids-input"
                          value={memberSearch}
                          placeholder="Search people…"
                          onChange={(e) => setMemberSearch(e.target.value)}
                        />
                        <div className="bulk-queue" style={{ marginTop: 6, maxHeight: 160 }}>
                          {peopleList.map((p) => {
                            const checked = newRoomMembers.includes(p.principal_id);
                            return (
                              <label
                                key={p.principal_id}
                                className="bulk-queue-row"
                                style={{ cursor: "pointer" }}
                              >
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setNewRoomMembers((prev) =>
                                        checked
                                          ? prev.filter((id) => id !== p.principal_id)
                                          : [...prev, p.principal_id],
                                      )
                                    }
                                  />
                                  <span>{p.display_name}</span>
                                </span>
                                <span className="lbl">{p.principal_id}</span>
                              </label>
                            );
                          })}
                          {peopleList.length === 0 && (
                            <div className="lbl" style={{ padding: 10 }}>
                              No matching people found.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {wizardStep === 2 && chosenSpaceId && (
                <>
                  <BulkUploader
                    spaceId={chosenSpaceId}
                    onArtifactsAdded={(ids) => {
                      setSelectedFileIds((prev) => [...new Set([...prev, ...ids])]);
                      void refreshWizardFiles(chosenSpaceId);
                    }}
                  />

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>
                      Files in this room ({selectedFileIds.length} selected of {roomFiles.length})
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedFileIds(roomFiles.map((f) => f.artifact_id))}
                        disabled={roomFiles.length === 0}
                      >
                        Select all
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedFileIds([])}
                        disabled={selectedFileIds.length === 0}
                      >
                        Clear
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={loadingFiles}
                        onClick={() => void refreshWizardFiles(chosenSpaceId)}
                      >
                        <RefreshCw size={12} /> Refresh
                      </Button>
                    </div>
                  </div>

                  {roomFiles.length === 0 ? (
                    <div className="lbl">
                      {loadingFiles ? "Loading files…" : "No files in this room yet. Drop files above to start."}
                    </div>
                  ) : (
                    <div className="bulk-queue" style={{ maxHeight: 240 }}>
                      {roomFiles.map((f) => {
                        const checked = selectedFileIds.includes(f.artifact_id);
                        return (
                          <div key={f.artifact_id} className="bulk-queue-row">
                            <label
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 8,
                                minWidth: 0,
                                flex: 1,
                                cursor: "pointer",
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedFileIds((prev) =>
                                    checked
                                      ? prev.filter((id) => id !== f.artifact_id)
                                      : [...prev, f.artifact_id],
                                  )
                                }
                              />
                              <FileText size={13} className="shrink-0" style={{ color: "var(--muted-text)" }} />
                              <span className="bulk-queue-name" title={f.name}>
                                {f.name}
                              </span>
                            </label>
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                              {f.page_count ? <span className="lbl">{f.page_count}p</span> : null}
                              {f.size_bytes ? <span className="lbl">{formatBytes(f.size_bytes)}</span> : null}
                              <FileStateBadge file={f} />
                              {f.text_state === "failed" && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() =>
                                    void gridsApi
                                      .readFileAgain(chosenSpaceId, f.artifact_id)
                                      .then(() => refreshWizardFiles(chosenSpaceId))
                                  }
                                >
                                  Retry
                                </Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {wizardStep === 3 && (
                <>
                  <div>
                    <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                      Review grid title
                    </label>
                    <input
                      className="grids-input"
                      value={gridTitle}
                      maxLength={160}
                      placeholder="e.g. Credit agreements — Q4 diligence"
                      onChange={(e) => setGridTitle(e.target.value)}
                    />
                  </div>

                  <div>
                    <div className="lbl" style={{ marginBottom: 6 }}>
                      Load a starter or saved question set
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {sets.map((s) => (
                        <Button
                          key={s.set_id}
                          size="sm"
                          variant="outline"
                          onClick={() => applyQuestionSetToWizard(s)}
                        >
                          <Plus size={12} /> {s.name} ({s.questions.length})
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                      Questions ({wizardQuestions.length} / 40)
                    </div>
                    <QuestionListBuilder questions={wizardQuestions} onChange={setWizardQuestions} />
                  </div>
                </>
              )}
            </div>

            <div className="grids-modal-foot">
              <div className="lbl">
                {wizardStep === 2 && "Files still reading in the background can be added now — answers begin as each finishes."}
                {wizardStep === 3 &&
                  `${selectedFileIds.length} file${selectedFileIds.length === 1 ? "" : "s"} · ${wizardQuestions.length} question${wizardQuestions.length === 1 ? "" : "s"}`}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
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
            </div>
          </div>
        </div>
      )}

      {/* Question Set Create / Edit Modal */}
      {editingSet && (
        <div
          className="grids-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editingSet.setId ? "Edit question set" : "New question set"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingSet(null);
          }}
        >
          <div className="grids-modal">
            <div className="grids-modal-head">
              <h2>{editingSet.setId ? "Edit question set" : "New question set"}</h2>
              <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setEditingSet(null)}>
                <X size={15} />
              </Button>
            </div>
            <div className="grids-modal-body">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 220px", gap: 10 }}>
                <div>
                  <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                    Name
                  </label>
                  <input
                    className="grids-input"
                    value={editingSet.name}
                    maxLength={120}
                    placeholder="e.g. Leveraged loan checklist"
                    onChange={(e) => setEditingSet({ ...editingSet, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                    Visibility
                  </label>
                  <select
                    className="grids-select"
                    style={{ width: "100%" }}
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
                <label className="lbl" style={{ display: "block", marginBottom: 4 }}>
                  Description (optional)
                </label>
                <input
                  className="grids-input"
                  value={editingSet.description}
                  maxLength={400}
                  placeholder="When to use this set of questions"
                  onChange={(e) => setEditingSet({ ...editingSet, description: e.target.value })}
                />
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Questions ({editingSet.questions.length} / 40)
                </div>
                <QuestionListBuilder
                  questions={editingSet.questions}
                  onChange={(qs) => setEditingSet({ ...editingSet, questions: qs })}
                />
              </div>
            </div>
            <div className="grids-modal-foot">
              <span className="lbl">
                {editingSet.questions.length === 0 && (
                  <>
                    <AlertTriangle size={12} style={{ display: "inline", marginRight: 4, verticalAlign: -2 }} />
                    Add at least one question to save.
                  </>
                )}
              </span>
              <div style={{ display: "flex", gap: 8 }}>
                <Button variant="ghost" onClick={() => setEditingSet(null)}>
                  Cancel
                </Button>
                <Button
                  variant="accent"
                  disabled={savingSet || !editingSet.name.trim() || editingSet.questions.length === 0}
                  onClick={() => void handleSaveSet()}
                >
                  {savingSet ? "Saving…" : "Save question set"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
