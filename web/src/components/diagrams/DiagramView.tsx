import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Download,
  ExternalLink,
  History,
  Loader2,
  Maximize2,
  MessageSquare,
  RotateCcw,
  Save,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { api, type ArtifactComment, type ArtifactDetail, type Person } from "@/lib/api";
import {
  diagramsApi,
  parseDiagramVersionConflict,
  triggerBlobDownload,
  type DiagramCollaboratorWire,
  type DiagramDetail,
  type DiagramVersionConflict,
  type SelectedDiagramElement,
} from "@/lib/diagrams";
import type { FeatureViewProps } from "@/lib/features";
import { ifDiscardable, registerUnsavedSource } from "@/lib/unsaved-guard";
import { dateTime } from "@/lib/utils";
import { CommentsPanel } from "../review/CommentsPanel";
import { Menu, MenuItem } from "../ui/Menu";
import { Badge, Button, Input } from "../ui/primitives";
import {
  DiagramCanvas,
  type DiagramCanvasHandle,
  type DiagramConnectionStatus,
  type RemoteVersionEvent,
} from "./DiagramCanvas";
import {
  DG_BANNER_CLS,
  DG_MODAL_BACKDROP,
  DG_MODAL_BOX,
  DiagramConflictBanner,
  LiveStatusPill,
} from "./DiagramCard";

export function DiagramView({
  diagramId,
  me,
  navigate,
}: FeatureViewProps & { diagramId: string }) {
  const canvasRef = useRef<DiagramCanvasHandle>(null);
  const shownIdRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);
  const dirtyRef = useRef(false);

  const [detail, setDetail] = useState<DiagramDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  dirtyRef.current = dirty;
  const [connStatus, setConnStatus] = useState<DiagramConnectionStatus>("connecting");
  const [reconnectKey, setReconnectKey] = useState(0);
  const [collaborators, setCollaborators] = useState<DiagramCollaboratorWire[]>([]);

  // Save version modal + conflict handling
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  const [postToRoom, setPostToRoom] = useState(true);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<DiagramVersionConflict | null>(null);

  // Ask agent to collaborate / revise
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentPrompt, setAgentPrompt] = useState("");
  const [agentBusy, setAgentBusy] = useState(false);
  const [selectedElements, setSelectedElements] = useState<SelectedDiagramElement[]>([]);
  const [scopeToSelection, setScopeToSelection] = useState(true);

  // Comments side drawer
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [artifactDetail, setArtifactDetail] = useState<ArtifactDetail | null>(null);
  const [comments, setComments] = useState<ArtifactComment[]>([]);
  const [people, setPeople] = useState<Person[]>([]);

  // M18: Guard navigation and browser close when diagram has unsaved edits.
  useEffect(() => {
    return registerUnsavedSource(() =>
      dirtyRef.current ? "You have unsaved diagram changes. Save a new version or discard them?" : null,
    );
  }, []);

  const loadDiagram = useCallback(async (id: string) => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await diagramsApi.get(id);
      if (loadSeqRef.current !== seq) return;
      if (shownIdRef.current !== data.diagram_id) {
        // The previous diagram's comments must not stay open here: a new comment or reply would go to that diagram.
        setArtifactDetail(null);
        setComments([]);
      }
      shownIdRef.current = data.diagram_id;
      setDetail(data);
      setTitleDraft(data.title);
      setDirty(false);
      setConflict(null);
      setSelectedElements([]);
      void api
        .space(data.space_id)
        .then((sp) => {
          if (loadSeqRef.current === seq) setPeople(sp.people ?? []);
        })
        .catch(() => undefined);
      void api
        .artifactDetail(data.space_id, data.artifact_id)
        .then((ad) => {
          if (loadSeqRef.current !== seq) return;
          setArtifactDetail(ad);
          setComments(ad.comments ?? []);
        })
        .catch(() => undefined);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      setError((err as Error).message || "Could not open this diagram.");
    } finally {
      if (loadSeqRef.current === seq) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (shownIdRef.current === diagramId && detail) return;
    void loadDiagram(diagramId);
  }, [diagramId, detail, loadDiagram]);

  const refreshComments = useCallback(async () => {
    if (!detail) return;
    const seq = loadSeqRef.current;
    try {
      const ad = await api.artifactDetail(detail.space_id, detail.artifact_id, { fresh: true });
      if (loadSeqRef.current !== seq) return;
      setArtifactDetail(ad);
      setComments(ad.comments ?? []);
    } catch {
      /* ignore */
    }
  }, [detail]);

  const isOldVersion = Boolean(detail && detail.diagram_id !== detail.latest_diagram_id);
  const livePaused = connStatus === "paused" || connStatus === "expired" || connStatus === "revoked";
  const canEditLive = Boolean(detail?.can_edit && !isOldVersion && !livePaused);

  const handleSaveVersion = async (overwriteNewer = false) => {
    if (!detail || saving || isOldVersion) return;
    setSaving(true);
    try {
      const elements = canvasRef.current?.getElements() ?? detail.document.elements;
      const appState = canvasRef.current?.getAppState() ?? detail.document.appState;
      const clientId = canvasRef.current?.getClientId() ?? undefined;
      const created = await diagramsApi.saveVersion(detail.diagram_id, {
        title: titleDraft.trim() || detail.title,
        description: detail.description,
        elements,
        app_state: appState,
        note: saveNote.trim(),
        post_message: postToRoom,
        base_version: detail.version,
        overwrite_newer: overwriteNewer,
        ...(clientId ? { sender_client_id: clientId } : {}),
      });
      shownIdRef.current = created.diagram_id;
      setDetail(created);
      setTitleDraft(created.title);
      canvasRef.current?.notifySavedVersion(created.diagram_id, created.document.elements);
      setDirty(false);
      setSaveOpen(false);
      setSaveNote("");
      setConflict(null);
      toast.success(`Saved v${created.version}`);
      if (created.warnings?.length) {
        for (const w of created.warnings) toast.warning(w);
      }
      navigate({ view: "diagram", diagramId: created.diagram_id }, true);
    } catch (err) {
      const c = parseDiagramVersionConflict(err);
      if (c) {
        setConflict(c);
        setSaveOpen(false);
      } else {
        toast.error((err as Error).message || "Could not save diagram version.");
      }
    } finally {
      setSaving(false);
    }
  };

  // C2 / M10: Explicit restore copies ONLY persisted historical elements server-side.
  const handleRestoreVersion = async () => {
    if (!detail || saving || !isOldVersion) return;
    setSaving(true);
    try {
      const clientId = canvasRef.current?.getClientId() ?? undefined;
      const restored = await diagramsApi.saveVersion(detail.diagram_id, {
        restore_version: true,
        note: `Restored from v${detail.version}`,
        post_message: true,
        ...(clientId ? { sender_client_id: clientId } : {}),
      });
      shownIdRef.current = restored.diagram_id;
      setDetail(restored);
      setTitleDraft(restored.title);
      setDirty(false);
      setConflict(null);
      toast.success(`Restored v${detail.version} as v${restored.version}`);
      navigate({ view: "diagram", diagramId: restored.diagram_id }, true);
    } catch (err) {
      const c = parseDiagramVersionConflict(err);
      if (c) {
        setConflict(c);
      } else {
        toast.error((err as Error).message || "Could not restore this version.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRemoteVersion = useCallback(
    (ev: RemoteVersionEvent) => {
      if (!detail) return;
      if (ev.artifact_id === detail.diagram_id && ev.version === detail.version) return;
      const who = ev.saved_by_name || ev.saved_by || "A collaborator";
      toast.info(`${who} updated diagram to v${ev.version}${ev.save_note ? `: ${ev.save_note}` : ""}`);
      void diagramsApi
        .get(ev.artifact_id)
        .then((fresh) => {
          shownIdRef.current = fresh.diagram_id;
          setDetail(fresh);
          setTitleDraft(fresh.title);
          setConflict(null);
          navigate({ view: "diagram", diagramId: fresh.diagram_id }, true);
        })
        .catch(() => undefined);
    },
    [detail, navigate],
  );

  const handleAskAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !agentPrompt.trim() || agentBusy || isOldVersion) return;
    setAgentBusy(true);
    try {
      const liveSelected = canvasRef.current?.getSelectedElements() ?? selectedElements;
      const chosen = scopeToSelection && liveSelected.length > 0 ? liveSelected.slice(0, 50) : undefined;
      await api.reviseArtifactWithAgent(detail.space_id, detail.latest_diagram_id || detail.artifact_id, {
        instruction: agentPrompt.trim(),
        role: "lead",
        include_open_comments: comments.some((c) => c.status === "open" && !c.deleted_at),
        ...(chosen ? { selected_elements: chosen } : {}),
      });
      setAgentPrompt("");
      setAgentOpen(false);
      toast.success("Agent is updating this diagram — edits will stream live onto your canvas.");
    } catch (err) {
      toast.error((err as Error).message || "Could not start agent update.");
    } finally {
      setAgentBusy(false);
    }
  };

  const handleExport = async (fmt: "png" | "jpeg" | "svg" | "json") => {
    if (!detail || !canvasRef.current) return;
    const slug = (titleDraft || detail.title || "diagram")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-|-$/g, "") || "diagram";
    try {
      if (fmt === "png") {
        const blob = await canvasRef.current.exportPngBlob();
        triggerBlobDownload(blob, `${slug}-v${detail.version}.png`);
      } else if (fmt === "jpeg") {
        const blob = await canvasRef.current.exportJpegBlob();
        triggerBlobDownload(blob, `${slug}-v${detail.version}.jpg`);
      } else if (fmt === "svg") {
        const svg = await canvasRef.current.exportSvgString();
        triggerBlobDownload(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), `${slug}-v${detail.version}.svg`);
      } else {
        const json = canvasRef.current.exportJsonString(titleDraft || detail.title, detail.description);
        triggerBlobDownload(
          new Blob([json], { type: "application/json;charset=utf-8" }),
          `${slug}-v${detail.version}.excalidraw`,
        );
      }
    } catch (err) {
      toast.error((err as Error).message || `Could not export ${fmt.toUpperCase()}.`);
    }
  };

  const uniquePeopleOnline = useMemo(() => {
    const byPid = new Map<string, DiagramCollaboratorWire>();
    for (const c of collaborators) {
      if (!byPid.has(c.principal_id)) byPid.set(c.principal_id, c);
    }
    return [...byPid.values()];
  }, [collaborators]);

  const openCommentsCount = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at).length,
    [comments],
  );

  if (loading && !detail) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center bg-[var(--bg)]">
        <div className="lbl flex items-center gap-2">
          <Loader2 size={15} className="animate-spin" />
          Loading collaborative canvas…
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="h-full overflow-auto bg-[var(--bg)]">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-5 px-7 pt-6 pb-12 max-[740px]:gap-3.5 max-[740px]:px-3.5 max-[740px]:pt-4 max-[740px]:pb-10">
          <div className="alert-box">{error || "Diagram not found."}</div>
          <div>
            <Button variant="outline" onClick={() => navigate({ view: "diagrams" })}>
              <ArrowLeft size={14} />
              Back to Diagrams
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const latestVersionObj = detail.versions[0];

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg)]" data-testid="diagram-workspace">
      <header className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--card)] px-3.5 py-2 max-[740px]:gap-1.5 max-[740px]:px-2.5 max-[740px]:py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-[740px]:w-full max-[740px]:flex-nowrap max-[740px]:gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => ifDiscardable(() => navigate({ view: "space", spaceId: detail.space_id }))}
            title={`Back to ${detail.space_name}`}
            aria-label={`Back to ${detail.space_name}`}
          >
            <ArrowLeft size={14} />
            <span className="max-[740px]:hidden">{detail.space_name}</span>
          </Button>
          <input
            aria-label="Diagram title"
            className="min-w-[140px] max-w-[300px] rounded-md border border-transparent bg-transparent px-[7px] py-[3px] text-[14.5px] font-[620] text-[var(--text)] hover:border-[var(--line)] focus:border-[var(--brand-accent)] focus:bg-[var(--bg)] focus:outline-none max-[740px]:flex-1 max-[740px]:min-w-0 max-[740px]:max-w-none max-[740px]:px-[5px] max-[740px]:text-ellipsis"
            value={titleDraft}
            disabled={!canEditLive}
            onChange={(e) => {
              setTitleDraft(e.target.value);
              setDirty(true);
            }}
          />
          {detail.versions.length > 1 ? (
            <select
              aria-label="Diagram version"
              className="version-select"
              value={detail.diagram_id}
              onChange={(e) => {
                const nextId = e.target.value;
                ifDiscardable(() => navigate({ view: "diagram", diagramId: nextId }));
              }}
            >
              {detail.versions.map((v) => (
                <option key={v.diagram_id} value={v.diagram_id}>
                  v{v.version} · {v.saved_by_name || v.saved_by || "Saved"} · {dateTime(v.created_at)}
                </option>
              ))}
            </select>
          ) : (
            <Badge variant="outline">v{detail.version}</Badge>
          )}
          <LiveStatusPill isLatest={!isOldVersion} status={connStatus} hideLabelOnMobile />
          {!isOldVersion && uniquePeopleOnline.length > 0 && (
            <div className="inline-flex items-center gap-1 max-[740px]:hidden" aria-label="Active collaborators">
              <Users size={12} className="text-muted-foreground" />
              {uniquePeopleOnline.slice(0, 5).map((c) => (
                <span
                  key={c.principal_id}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] px-[7px] py-0.5 text-[11.5px] font-medium"
                  style={{ borderColor: c.color.stroke, background: c.color.background, color: "#0f172a" }}
                >
                  <span className="size-1.5 rounded-full" style={{ background: c.color.stroke }} />
                  {c.principal_id === me.principal_id ? `${c.display_name} (you)` : c.display_name}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 max-[740px]:w-full max-[740px]:flex-nowrap max-[740px]:gap-1.5 max-[740px]:overflow-x-auto max-[740px]:pb-px max-[740px]:[scrollbar-width:none] max-[740px]:[&::-webkit-scrollbar]:hidden max-[740px]:[&>*]:shrink-0">
          <Button size="sm" variant="ghost" onClick={() => canvasRef.current?.zoomToFit()} title="Fit diagram to view">
            <Maximize2 size={13} />
            Fit
          </Button>
          <Button
            size="sm"
            variant={agentOpen || selectedElements.length > 0 ? "accent" : "outline"}
            onClick={() => setAgentOpen((o) => !o)}
            disabled={!canEditLive}
          >
            <Sparkles size={13} />
            {selectedElements.length > 0
              ? `Edit with agent (${selectedElements.length} selected)`
              : "Edit with agent"}
          </Button>
          <Button
            size="sm"
            variant={commentsOpen ? "accent" : "outline"}
            onClick={() => setCommentsOpen((o) => !o)}
          >
            <MessageSquare size={13} />
            Comments{openCommentsCount ? ` (${openCommentsCount})` : ""}
          </Button>
          <Menu
            label="Download diagram"
            align="end"
            triggerClassName="btn small"
            trigger={
              <>
                <Download size={13} />
                Download
                <ChevronDown size={12} />
              </>
            }
          >
            <MenuItem icon={<Download size={14} />} onClick={() => void handleExport("png")}>
              Download PNG (.png)
            </MenuItem>
            <MenuItem icon={<Download size={14} />} onClick={() => void handleExport("jpeg")}>
              Download JPEG (.jpg)
            </MenuItem>
            <MenuItem icon={<Download size={14} />} onClick={() => void handleExport("svg")}>
              Download SVG (.svg)
            </MenuItem>
            <MenuItem icon={<Download size={14} />} onClick={() => void handleExport("json")}>
              Download raw (.excalidraw)
            </MenuItem>
          </Menu>
          {isOldVersion ? (
            <Button
              size="sm"
              variant="accent"
              disabled={!detail.can_edit || saving}
              onClick={() => void handleRestoreVersion()}
            >
              <RotateCcw size={13} />
              {saving ? "Restoring…" : `Restore v${detail.version}`}
            </Button>
          ) : (
            <Button
              size="sm"
              variant={dirty ? "accent" : "outline"}
              disabled={!canEditLive || saving}
              onClick={() => setSaveOpen(true)}
              data-testid="diagram-save-btn"
            >
              <Save size={13} />
              {dirty ? `Save v${detail.version + 1}` : "Save version"}
            </Button>
          )}
        </div>
      </header>

      {isOldVersion && (
        <div className={DG_BANNER_CLS} role="status">
          <div className="flex items-center gap-2">
            <History size={15} />
            <span>
              Viewing historical snapshot <strong>v{detail.version}</strong> (read-only). Live edits happen on the
              latest version{latestVersionObj ? ` (v${latestVersionObj.version})` : ""}.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate({ view: "diagram", diagramId: detail.latest_diagram_id })}
            >
              <ExternalLink size={12} />
              Open latest{latestVersionObj ? ` (v${latestVersionObj.version})` : ""}
            </Button>
            {detail.can_edit && (
              <Button size="sm" variant="accent" onClick={() => void handleRestoreVersion()} disabled={saving}>
                <RotateCcw size={12} />
                Restore v{detail.version}
              </Button>
            )}
          </div>
        </div>
      )}

      {!isOldVersion && connStatus === "expired" && (
        <div className={DG_BANNER_CLS} role="alert">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} />
            <span>Your session expired. Sign in again or refresh the page to resume live sync.</span>
          </div>
          <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
            Refresh
          </Button>
        </div>
      )}

      {!isOldVersion && connStatus === "paused" && (
        <div className={DG_BANNER_CLS} role="status">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} />
            <span>
              This diagram was updated and live editing on this view is paused. Refresh to view available versions.
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setReconnectKey((k) => k + 1);
              void loadDiagram(detail.diagram_id);
            }}
          >
            Refresh
          </Button>
        </div>
      )}

      {conflict && (
        <DiagramConflictBanner
          conflict={conflict}
          saving={saving}
          onOpenVersion={(id) => navigate({ view: "diagram", diagramId: id })}
          onSaveOverwrite={() => void handleSaveVersion(true)}
        />
      )}

      {agentOpen && canEditLive && (
        <form
          className="flex flex-col gap-2 border-b border-[var(--line)] bg-[var(--card)] px-3.5 py-2.5 max-[740px]:px-2.5 max-[740px]:py-2"
          onSubmit={(e) => void handleAskAgent(e)}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={agentPrompt}
              onChange={(e) => setAgentPrompt(e.target.value)}
              placeholder={
                selectedElements.length > 0
                  ? "Ask Conclave to review, explain, or revise the selected elements…"
                  : "Ask Conclave to add components, connect services, reorganize, or annotate this diagram…"
              }
              className="flex-[1_1_320px]"
              autoFocus
            />
            <Button type="submit" size="sm" variant="accent" disabled={!agentPrompt.trim() || agentBusy}>
              {agentBusy ? "Starting…" : "Ask agent"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAgentOpen(false)}>
              Cancel
            </Button>
          </div>
          {selectedElements.length > 0 && (
            <label className="lbl inline-flex items-center gap-1.5 text-[12px]">
              <input
                type="checkbox"
                checked={scopeToSelection}
                onChange={(e) => setScopeToSelection(e.target.checked)}
              />
              <span>
                Focus on {selectedElements.length} selected element{selectedElements.length === 1 ? "" : "s"}:{" "}
                {selectedElements
                  .slice(0, 3)
                  .map((el) => el.label || el.type)
                  .join(", ")}
                {selectedElements.length > 3 ? ` +${selectedElements.length - 3} more` : ""}
              </span>
            </label>
          )}
          <div className="lbl text-[11.5px]">
            Your live canvas edits are visible to the agent and preserved when it applies updates.
          </div>
        </form>
      )}

      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        <DiagramCanvas
          ref={canvasRef}
          diagramId={detail.diagram_id}
          seriesId={detail.series_id}
          initialDocument={detail.document}
          readOnly={!canEditLive}
          liveEnabled={Boolean(detail.can_edit && !isOldVersion)}
          reconnectKey={reconnectKey}
          onDirtyChange={setDirty}
          onSelectionChange={(els) => {
            setSelectedElements(els);
            if (els.length > 0) setScopeToSelection(true);
          }}
          onCollaboratorsChange={setCollaborators}
          onStatusChange={setConnStatus}
          onRemoteVersion={handleRemoteVersion}
        />

        {commentsOpen && artifactDetail && (
          <aside
            className="flex w-[340px] max-w-[42vw] min-h-0 flex-col overflow-auto border-l border-[var(--line)] bg-[var(--card)] max-[740px]:fixed max-[740px]:inset-0 max-[740px]:z-[70] max-[740px]:w-full max-[740px]:max-w-[100vw] max-[740px]:border-l-0 max-[740px]:pt-[env(safe-area-inset-top)] max-[740px]:pb-[env(safe-area-inset-bottom)]"
            aria-label="Diagram comments"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-3.5 py-3 text-[13px] font-semibold">
              <span>Review comments</span>
              <Button
                size="icon"
                variant="ghost"
                className="hidden max-[740px]:inline-flex"
                aria-label="Close comments"
                onClick={() => setCommentsOpen(false)}
              >
                <X size={15} />
              </Button>
            </div>
            <div className="flex-1 p-3">
              <CommentsPanel
                spaceId={detail.space_id}
                me={me.principal_id}
                artifact={artifactDetail.artifact}
                mode="diagram"
                versions={artifactDetail.versions}
                comments={comments}
                reviews={[]}
                people={people}
                pendingAnchor={null}
                selectedCommentId={null}
                onClearPendingAnchor={() => undefined}
                onSelectComment={() => undefined}
                onCommentsChanged={() => void refreshComments()}
                onReviewsChanged={() => undefined}
                onOpenVersion={(id) => ifDiscardable(() => navigate({ view: "diagram", diagramId: id }))}
              />
            </div>
          </aside>
        )}
      </div>

      {saveOpen && (
        <div className={DG_MODAL_BACKDROP} onClick={() => !saving && setSaveOpen(false)}>
          <form
            className={DG_MODAL_BOX}
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveVersion(false);
            }}
          >
            <strong className="text-[15.5px]">Save diagram as v{detail.version + 1}</strong>
            <div className="lbl text-[12.5px]">
              Saves an immutable version snapshot to {detail.space_name} with full provenance and version history.
            </div>
            <label className="flex flex-col gap-[5px] text-[12.5px]">
              <span>Version note (optional)</span>
              <Input
                value={saveNote}
                onChange={(e) => setSaveNote(e.target.value)}
                placeholder="e.g. Added Redis cache and failover path"
                autoFocus
              />
            </label>
            <label className="flex items-center gap-[7px] text-[12.5px]">
              <input
                type="checkbox"
                checked={postToRoom}
                onChange={(e) => setPostToRoom(e.target.checked)}
              />
              Post updated diagram card to room feed
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setSaveOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" variant="accent" disabled={saving}>
                {saving ? "Saving…" : `Save v${detail.version + 1}`}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
