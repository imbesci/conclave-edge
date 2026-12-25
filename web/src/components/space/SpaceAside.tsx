import {
  CheckCircle2,
  Code2,
  FileText,
  GitCompare,
  Loader2,
  Plus,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { modeLabel } from "@/lib/agent-modes";
import {
  api,
  type Approval,
  type Artifact,
  type ChannelBinding,
  type PresenceViewer,
  type RoomMemory,
  type SpaceDetail,
  type SpaceTaskSummary,
} from "@/lib/api";
import { gridsApi, type RoomFileItem } from "@/lib/grids";
import { useFeature } from "@/lib/feature-flags";
import { isScenarioArtifact, navigateToScenario, type ScenarioHeadline } from "@/lib/scenarios";
import { cn, formatBytes } from "@/lib/utils";
import { TemplatePickerModal } from "../scenarios/TemplatePickerModal";
import { Avatar, Badge, Button } from "../ui/primitives";
import { RoomVerificationSetting } from "../verification/RoomVerificationSetting";
import { AsideSection } from "./AsideSection";
import { ApprovalCard } from "./Feed";

const ASIDE_WIDTH_KEY = "conclave.asideWidth";

function readAsideWidth(): number {
  try {
    const raw = Number(localStorage.getItem(ASIDE_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 240 && raw <= 520) return raw;
  } catch {
    /* ignore */
  }
  return 296;
}

/** What the run was asked, which is how people remember it. */
function runTitle(t: SpaceTaskSummary): string {
  const asked = (t.prompt ?? "").replace(/\s+/g, " ").trim();
  if (asked) return asked;
  const mode = modeLabel(t.agent_role);
  return mode === "Auto" ? "Agent run" : `${mode} run`;
}

/** "PDF" from the name when it has an ending, otherwise the kind the server gave it. */
function fileKind(name: string, kind: string): string {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1];
  return ext ? ext.toUpperCase() : kind;
}

type SpaceAsideProps = {
  space: SpaceDetail;
  files: Artifact[];
  memories: RoomMemory[];
  focusNoteId?: string | null;
  tasks: SpaceTaskSummary[];
  approvals: Approval[];
  presence: PresenceViewer[];
  bindings: ChannelBinding[];
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onOpenArtifact: (artifactId: string) => void;
  onCompareFiles: (leftId: string, rightId: string) => void;
  onAttachArtifactToSandbox: (artifact: Artifact) => void;
  onOpenTask: (taskId: string) => void;
  onUploadFiles: (files: FileList) => void;
  onOpenInvite: () => void;
  onMemoriesChanged: () => void;
  onDeleteMemory?: (memoryId: string) => Promise<void>;
  onBindingsChanged: () => void;
  onApprovalsChanged: () => void;
};

export function SpaceAside({
  space,
  files,
  memories,
  focusNoteId,
  tasks,
  approvals,
  presence,
  bindings,
  mobileOpen = false,
  onCloseMobile,
  onOpenArtifact,
  onCompareFiles,
  onAttachArtifactToSandbox,
  onOpenTask,
  onUploadFiles,
  onOpenInvite,
  onMemoriesChanged,
  onDeleteMemory,
  onBindingsChanged,
  onApprovalsChanged,
}: SpaceAsideProps) {
  const closed = Boolean(space.closed_at);
  const canDiff = useFeature("diff_viewer");
  const canSandboxPython = useFeature("sandbox.python");
  const canCalculators = useFeature("calculators");
  const canPinnedMemory = useFeature("pinned_memory");
  const canChatBridges = useFeature("chat_bridges");
  const canVerification = useFeature("verification");
  const [asideWidth, setAsideWidth] = useState<number>(readAsideWidth);
  const [resizing, setResizing] = useState(false);
  const asideScrollRef = useRef<HTMLDivElement>(null);
  const [highlightedNoteId, setHighlightedNoteId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusNoteId || !memories.some((m) => m.memory_id === focusNoteId)) return;
    setHighlightedNoteId(focusNoteId);
    const el = asideScrollRef.current?.querySelector<HTMLElement>(
      `[data-note-id="${CSS.escape(focusNoteId)}"]`,
    );
    el?.scrollIntoView({ block: "center" });
    const timer = window.setTimeout(() => setHighlightedNoteId(null), 3500);
    return () => window.clearTimeout(timer);
  }, [focusNoteId, memories]);

  // Pin note form
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const [pinTitle, setPinTitle] = useState("");
  const [pinBody, setPinBody] = useState("");
  const [pinning, setPinning] = useState(false);

  // File comparison picker
  const [compareMode, setCompareMode] = useState(false);
  const [compareLeft, setCompareLeft] = useState("");
  const [compareRight, setCompareRight] = useState("");
  const [scenarioPickerOpen, setScenarioPickerOpen] = useState(false);

  const roomScenarios = useMemo(() => {
    const bySeries = new Map<string, Artifact>();
    for (const f of files) {
      if (!isScenarioArtifact(f)) continue;
      const key = f.series_id || f.artifact_id;
      const prev = bySeries.get(key);
      if (!prev || (f.version ?? 1) > (prev.version ?? 1)) {
        bySeries.set(key, f);
      }
    }
    return [...bySeries.values()];
  }, [files]);

  const nonScenarioFiles = useMemo(
    () => files.filter((f) => !isScenarioArtifact(f)),
    [files],
  );

  // One row per file. Earlier versions are in the file's own viewer.
  const latestFiles = useMemo(() => {
    const latest = new Map<string, Artifact>();
    for (const f of nonScenarioFiles) {
      const id = f.series_id ?? f.artifact_id;
      const seen = latest.get(id);
      if (!seen || (f.version ?? 1) > (seen.version ?? 1)) latest.set(id, f);
    }
    return [...latest.values()];
  }, [nonScenarioFiles]);

  // Track background text-reading state for uploaded room files (P8).
  const [fileTextStates, setFileTextStates] = useState<Map<string, RoomFileItem>>(() => new Map());

  const loadFileStates = useCallback(async () => {
    if (nonScenarioFiles.length === 0) {
      setFileTextStates(new Map());
      return;
    }
    try {
      const page = await gridsApi.listRoomFiles(space.space_id, { limit: 200 });
      setFileTextStates(new Map(page.files.map((item) => [item.artifact_id, item])));
    } catch {
      /* ignore transient fetch failures */
    }
  }, [space.space_id, nonScenarioFiles.length]);

  useEffect(() => {
    void loadFileStates();
  }, [loadFileStates, nonScenarioFiles]);

  const anyFileReading = useMemo(() => {
    for (const st of fileTextStates.values()) {
      if (st.text_state === "waiting" || st.text_state === "reading") return true;
    }
    return false;
  }, [fileTextStates]);

  useEffect(() => {
    if (!anyFileReading) return;
    const timer = window.setInterval(() => void loadFileStates(), 3000);
    return () => window.clearInterval(timer);
  }, [anyFileReading, loadFileStates]);

  const persistWidth = useCallback((w: number) => {
    const clamped = Math.max(240, Math.min(520, Math.round(w)));
    setAsideWidth(clamped);
    try {
      localStorage.setItem(ASIDE_WIDTH_KEY, String(clamped));
    } catch {
      /* ignore */
    }
  }, []);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = asideWidth;
    setResizing(true);
    const onMove = (ev: PointerEvent) => {
      persistWidth(startW + (startX - ev.clientX));
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pendingApprovals = approvals.filter((a) => a.status === "pending");
  const onlineIds = new Set(presence.map((p) => p.principal_id));
  const activeTasks = tasks.filter(
    (t) => !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status),
  );
  const recentTasks = tasks.slice(0, 6);

  const createPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinBody.trim() || pinning) return;
    setPinning(true);
    try {
      await api.createMemory(space.space_id, {
        title: pinTitle.trim() || "Pinned note",
        body: pinBody.trim(),
      });
      setPinTitle("");
      setPinBody("");
      setPinFormOpen(false);
      toast.success("Pinned to room context");
      onMemoriesChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not pin note");
    } finally {
      setPinning(false);
    }
  };

  const deletePin = async (memoryId: string) => {
    if (onDeleteMemory) {
      await onDeleteMemory(memoryId);
      return;
    }
    try {
      await api.deleteMemory(space.space_id, memoryId);
      onMemoriesChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove pinned note");
    }
  };

  const confirmLink = async (bindingId: string, externalUserId: string) => {
    try {
      await api.confirmChannelLink(bindingId, externalUserId);
      toast.success("External channel identity linked");
      onBindingsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not confirm link");
    }
  };

  return (
    <aside
      className={cn(
        "aside",
        resizing && "sidebar-resizing",
        mobileOpen && "mobile-open",
      )}
      data-testid="conclave-aside"
      style={{ "--aside-w": `${asideWidth}px`, width: asideWidth } as React.CSSProperties}
      aria-label="Room details"
    >
      <div
        className="aside-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize context panel"
        onPointerDown={startResize}
      />

      {mobileOpen && onCloseMobile && (
        <div className="drawer-head">
          <strong>Details</strong>
          <Button size="icon" variant="ghost" onClick={onCloseMobile} aria-label="Close panel">
            <X size={14} />
          </Button>
        </div>
      )}

      <div ref={asideScrollRef} className="aside-scroll">
        {/* Pending approvals */}
        {pendingApprovals.length > 0 && (
          <AsideSection id="approvals" title="Waiting for approval" count={pendingApprovals.length}>
            <div className="aside-list">
              {pendingApprovals.map((a) => (
                <ApprovalCard
                  key={a.approval_id}
                  approval={{ ...a, space_id: a.space_id || space.space_id }}
                  compact
                  onDecided={() => onApprovalsChanged()}
                />
              ))}
            </div>
          </AsideSection>
        )}

        {/* Files & artifacts */}
        <AsideSection
          id="files"
          title="Files"
          count={latestFiles.length}
          testId="conclave-aside-files"
          forceOpen={compareMode}
          actions={
            <>
              {canDiff && nonScenarioFiles.length >= 2 && (
                <button
                  type="button"
                  className="icon-tiny"
                  title="Compare two files"
                  aria-label="Compare two files"
                  onClick={() => {
                    setCompareMode((m) => !m);
                    if (!compareLeft && nonScenarioFiles[0]) setCompareLeft(nonScenarioFiles[0].artifact_id);
                    if (!compareRight && nonScenarioFiles[1]) setCompareRight(nonScenarioFiles[1].artifact_id);
                  }}
                >
                  <GitCompare size={13} />
                </button>
              )}
              {!closed && (
                <label className="icon-tiny" title="Upload files" aria-label="Upload files">
                  <Plus size={14} />
                  <input
                    type="file"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      if (e.target.files?.length) onUploadFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </>
          }
        >

          {canDiff && compareMode && nonScenarioFiles.length >= 2 && (
            <div
              className="aside-card"
              style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}
            >
              <select
                value={compareLeft}
                onChange={(e) => setCompareLeft(e.target.value)}
                className="version-select"
              >
                {nonScenarioFiles.map((f) => (
                  <option key={f.artifact_id} value={f.artifact_id}>
                    {f.title || f.name}
                    {f.version ? ` (v${f.version})` : ""}
                  </option>
                ))}
              </select>
              <select
                value={compareRight}
                onChange={(e) => setCompareRight(e.target.value)}
                className="version-select"
              >
                {nonScenarioFiles.map((f) => (
                  <option key={f.artifact_id} value={f.artifact_id}>
                    {f.title || f.name}
                    {f.version ? ` (v${f.version})` : ""}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="accent"
                disabled={!compareLeft || !compareRight || compareLeft === compareRight}
                onClick={() => {
                  onCompareFiles(compareLeft, compareRight);
                  setCompareMode(false);
                }}
              >
                Compare selected
              </Button>
            </div>
          )}

          {nonScenarioFiles.length > 0 && (
            <div className="aside-list">
              {latestFiles.map((f) => {
                const rf = fileTextStates.get(f.artifact_id);
                const state = rf?.text_state;
                return (
                  <div key={f.artifact_id} className="aside-file-row">
                    <button
                      type="button"
                      className="aside-file-main link-btn"
                      onClick={() => onOpenArtifact(f.artifact_id)}
                    >
                      <FileText size={13} className="text-muted-foreground shrink-0" />
                      <div style={{ minWidth: 0, textAlign: "left" }}>
                        <div className="truncate" style={{ fontSize: 12.5, fontWeight: 500 }}>
                          {f.title || f.name}
                        </div>
                        <div
                          className="lbl aside-file-meta"
                        >
                          <span>
                            {[
                              fileKind(f.name, f.kind),
                              (f.version ?? 1) > 1 && `v${f.version}`,
                              f.size_bytes && formatBytes(f.size_bytes),
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                          {state === "waiting" && (
                            <Badge variant="secondary" title="Waiting to read text">
                              Waiting
                            </Badge>
                          )}
                          {state === "reading" && (
                            <Badge variant="accent" title="Reading text in the background">
                              <Loader2 size={10} className="animate-spin" />
                              Reading{rf?.pages_read ? ` p. ${rf.pages_read}` : "…"}
                            </Badge>
                          )}
                          {state === "no_text" && (
                            <Badge
                              variant="warning"
                              title={rf?.notice || "No readable text was found in this file"}
                            >
                              No text found
                            </Badge>
                          )}
                          {state === "failed" && (
                            <Badge
                              variant="destructive"
                              title={rf?.error || "File text could not be read"}
                            >
                              Couldn&apos;t read
                            </Badge>
                          )}
                        </div>
                      </div>
                    </button>
                    {!closed && canSandboxPython && (
                    <button
                      type="button"
                      className="icon-tiny"
                      title="Attach to next prompt for Python sandbox analysis"
                      aria-label={`Use ${f.name} in sandbox`}
                      onClick={() => onAttachArtifactToSandbox(f)}
                    >
                      <Code2 size={12} />
                    </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </AsideSection>

        {/* Calculators (Scenario models) */}
        {canCalculators && (
        <AsideSection
          id="calculators"
          title="Calculators"
          count={roomScenarios.length}
          actions={
            closed ? undefined : (
              <button
                type="button"
                className="icon-tiny"
                title="New calculator"
                aria-label="New calculator"
                onClick={() => setScenarioPickerOpen(true)}
              >
                <Plus size={14} />
              </button>
            )
          }
        >
          {roomScenarios.length > 0 && (
            <div className="aside-list">
              {roomScenarios.map((sc) => {
                const hl = Array.isArray(sc.meta?.headline)
                  ? (sc.meta.headline as ScenarioHeadline[]).slice(0, 2)
                  : [];
                return (
                  <button
                    key={sc.artifact_id}
                    type="button"
                    className="aside-card"
                    style={{ textAlign: "left", cursor: "pointer", width: "100%" }}
                    onClick={() => navigateToScenario(sc.artifact_id)}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                      <strong className="truncate" style={{ fontSize: 12.5 }}>
                        {sc.title || sc.name}
                      </strong>
                      {sc.version ? <Badge variant="outline" className="shrink-0 whitespace-nowrap">{`v${sc.version}`}</Badge> : null}
                    </div>
                    {hl.length > 0 && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                        {hl.map((h, i) => (
                          <span key={i} className="lbl" style={{ fontVariantNumeric: "tabular-nums" }}>
                            {h.label}: <strong style={{ color: "var(--text)" }}>{h.text}</strong>
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </AsideSection>
        )}

        {/* Pinned context notes */}
        {canPinnedMemory && (
        <AsideSection
          id="pinned"
          title="Pinned for the agents"
          count={memories.length}
          forceOpen={pinFormOpen || Boolean(highlightedNoteId)}
          actions={
            closed ? undefined : (
              <button
                type="button"
                className="icon-tiny"
                title="Add a note the agents always keep in mind"
                aria-label="Add a pinned note"
                onClick={() => setPinFormOpen((o) => !o)}
              >
                <Plus size={14} />
              </button>
            )
          }
        >

          {pinFormOpen && (
            <form
              onSubmit={(e) => void createPin(e)}
              className="aside-card"
              style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}
            >
              <input
                value={pinTitle}
                onChange={(e) => setPinTitle(e.target.value)}
                placeholder="Note title"
                style={{
                  height: 30,
                  borderRadius: 6,
                  border: "1px solid var(--input)",
                  background: "var(--card)",
                  color: "var(--text)",
                  padding: "0 8px",
                  fontSize: 12,
                }}
              />
              <textarea
                rows={3}
                required
                value={pinBody}
                onChange={(e) => setPinBody(e.target.value)}
                placeholder="Key assumption, thesis, or constraint for agents in this space…"
                style={{
                  borderRadius: 6,
                  border: "1px solid var(--input)",
                  background: "var(--card)",
                  color: "var(--text)",
                  padding: "6px 8px",
                  fontSize: 12,
                  fontFamily: "inherit",
                }}
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                <Button size="sm" variant="ghost" onClick={() => setPinFormOpen(false)}>
                  Cancel
                </Button>
                <Button size="sm" variant="accent" type="submit" disabled={pinning}>
                  Save
                </Button>
              </div>
            </form>
          )}

          {memories.length > 0 && (
            <div className="aside-list">
              {memories.map((m) => (
                <div
                  key={m.memory_id}
                  data-note-id={m.memory_id}
                  data-highlighted={highlightedNoteId === m.memory_id ? "true" : undefined}
                  className={cn("aside-card", highlightedNoteId === m.memory_id && "is-search-focus")}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: 6,
                    }}
                  >
                    <strong style={{ fontSize: 12.5, minWidth: 0, overflowWrap: "anywhere" }}>{m.title}</strong>
                    {!closed && (
                    <button
                      type="button"
                      className="icon-tiny"
                      style={{ flex: "none" }}
                      title="Remove pinned note"
                      aria-label="Remove pinned note"
                      onClick={() => void deletePin(m.memory_id)}
                    >
                      <Trash2 size={11} />
                    </button>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: "var(--soft)",
                      marginTop: 3,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {m.body.slice(0, 200)}
                    {m.body.length > 200 ? "…" : ""}
                  </div>
                  {m.agent_visible === false && (
                    <div className="lbl" style={{ marginTop: 4, color: "var(--warn-ink)" }}>
                      Pre-join epoch · hidden from agents
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </AsideSection>
        )}

        {/* Agent runs / tasks */}
        {recentTasks.length > 0 && (
          <AsideSection
            id="runs"
            title="Runs"
            count={tasks.length}
            note={activeTasks.length > 0 ? `${activeTasks.length} running` : undefined}
          >
            <div className="aside-list">
              {recentTasks.map((t) => {
                const live = !["done", "completed", "failed", "cancelled", "canceled"].includes(
                  t.status,
                );
                return (
                  <button
                    key={t.task_id}
                    type="button"
                    className="aside-task-row"
                    title={t.prompt ?? undefined}
                    onClick={() => onOpenTask(t.task_id)}
                  >
                    <span
                      className={cn(
                        "dot",
                        live ? "running" : t.status === "failed" ? "failed" : "done",
                      )}
                    />
                    <span className="truncate" style={{ flex: 1, textAlign: "left" }}>
                      {runTitle(t)}
                    </span>
                    {(live || t.status === "failed") && <span className="lbl">{live ? "running" : "failed"}</span>}
                  </button>
                );
              })}
            </div>
          </AsideSection>
        )}

        {/* People & live presence */}
        {space.kind !== "personal" && (
          <AsideSection
            id="people"
            title="People"
            count={space.people.length}
            actions={
              space.kind === "private" && !closed ? (
                <button
                  type="button"
                  className="icon-tiny"
                  title="Invite people"
                  aria-label="Invite people"
                  onClick={onOpenInvite}
                >
                  <UserPlus size={13} />
                </button>
              ) : undefined
            }
          >
            <div className="aside-list">
              {space.people.map((p) => (
                <div key={p.principal_id} className="aside-person-row">
                  <Avatar pid={p.principal_id} name={p.display_name} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="truncate" style={{ fontSize: 12.5, fontWeight: 500 }}>
                      {p.display_name}
                    </div>
                    
                  </div>
                  {onlineIds.has(p.principal_id) && (
                    <span
                      className="dot done"
                      title="Viewing now"
                      aria-label="Online"
                    />
                  )}
                </div>
              ))}
            </div>
          </AsideSection>
        )}
        {/* Connected channel bridges */}
        {canChatBridges && bindings.length > 0 && (
          <AsideSection id="bridges" title="Linked channels" count={bindings.length}>
            <div className="aside-list">
              {bindings.map((b) => (
                <div key={b.binding_id} className="aside-card">
                  <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <Badge variant="outline" className="shrink-0">{b.provider}</Badge>
                    <strong style={{ fontSize: 12.5, minWidth: 0, overflowWrap: "anywhere" }}>
                      {b.external_channel_name || b.external_channel_id}
                    </strong>
                  </div>
                  {!closed && (b.my_pending_links ?? []).map((extId) => (
                    <div
                      key={extId}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                        marginTop: 6,
                      }}
                    >
                      <span className="lbl">Confirm link: {extId}</span>
                      <Button
                        size="sm"
                        variant="accent"
                        onClick={() => void confirmLink(b.binding_id, extId)}
                      >
                        <CheckCircle2 size={12} /> Confirm
                      </Button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </AsideSection>
        )}

        {/* Answer checking mode for this room */}
        {!closed && canVerification && <RoomVerificationSetting spaceId={space.space_id} />}
      </div>
      {canCalculators && scenarioPickerOpen && (
        <TemplatePickerModal
          spaceId={space.space_id}
          onClose={() => setScenarioPickerOpen(false)}
        />
      )}
    </aside>
  );
}
