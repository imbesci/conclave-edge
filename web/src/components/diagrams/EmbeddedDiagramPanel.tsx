import { AlertTriangle, ExternalLink, Save, Users } from "lucide-react";
import { forwardRef, lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import type { Artifact } from "@/lib/api";
import {
  diagramsApi,
  navigateToDiagram,
  parseDiagramVersionConflict,
  type DiagramCollaboratorWire,
  type DiagramDocument,
  type DiagramVersionConflict,
  type SelectedDiagramElement,
} from "@/lib/diagrams";
import { registerUnsavedSource } from "@/lib/unsaved-guard";
import { Button } from "../ui/primitives";
import type { DiagramCanvasHandle, DiagramConnectionStatus, RemoteVersionEvent } from "./DiagramCanvas";

import "./diagrams.css";

const LazyDiagramCanvas = lazy(() =>
  import("./DiagramCanvas").then((m) => ({ default: m.DiagramCanvas })),
);

export type EmbeddedDiagramPanelHandle = {
  hasUnsavedChanges: () => boolean;
  getSelectedElements: () => SelectedDiagramElement[];
  exportPngBlob: () => Promise<Blob>;
  exportJpegBlob: () => Promise<Blob>;
  exportSvgString: () => Promise<string>;
};

export const EmbeddedDiagramPanel = forwardRef<
  EmbeddedDiagramPanelHandle,
  {
    artifact: Artifact;
    content: string;
    isLatest?: boolean;
    readOnly?: boolean;
    onSaved?: (created: Artifact) => void;
    onSelectVersion?: (artifactId: string) => void;
    onSelectionChange?: (selected: SelectedDiagramElement[]) => void;
  }
>(function EmbeddedDiagramPanel(
  { artifact, content, isLatest = true, readOnly = false, onSaved, onSelectVersion, onSelectionChange },
  ref,
) {
  const canvasRef = useRef<DiagramCanvasHandle>(null);
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  dirtyRef.current = dirty;
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<DiagramConnectionStatus>(isLatest ? "connecting" : "offline");
  const [collabs, setCollabs] = useState<DiagramCollaboratorWire[]>([]);
  const [conflict, setConflict] = useState<DiagramVersionConflict | null>(null);

  useEffect(() => {
    return registerUnsavedSource(() =>
      dirtyRef.current ? "You have unsaved diagram edits in this panel." : null,
    );
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      hasUnsavedChanges: () => dirtyRef.current,
      getSelectedElements: () => canvasRef.current?.getSelectedElements() ?? [],
      exportPngBlob: async () => {
        if (!canvasRef.current) throw new Error("Diagram canvas is still loading.");
        return await canvasRef.current.exportPngBlob();
      },
      exportJpegBlob: async () => {
        if (!canvasRef.current) throw new Error("Diagram canvas is still loading.");
        return await canvasRef.current.exportJpegBlob();
      },
      exportSvgString: async () => {
        if (!canvasRef.current) throw new Error("Diagram canvas is still loading.");
        return await canvasRef.current.exportSvgString();
      },
    }),
    [],
  );

  // M18: Strictly detect missing/corrupt content so we NEVER render or save an empty scene on load/parse failure!
  const parsedState = useMemo<{ doc: DiagramDocument | null; error: string | null }>(() => {
    if (!content || !content.trim()) {
      return { doc: null, error: "Diagram content is still loading or unavailable." };
    }
    try {
      const parsed = JSON.parse(content) as Partial<DiagramDocument>;
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.elements)) {
        return {
          doc: {
            type: "excalidraw",
            version: 2,
            source: "conclave",
            title: parsed.title || artifact.title || artifact.name || "Untitled diagram",
            description: parsed.description || "",
            elements: parsed.elements,
            appState: parsed.appState,
          },
          error: null,
        };
      }
      return { doc: null, error: "This diagram file does not contain a valid Excalidraw scene." };
    } catch {
      return { doc: null, error: "Could not parse diagram JSON — saving is disabled to prevent data loss." };
    }
  }, [content, artifact.title, artifact.name]);

  const livePaused = status === "paused" || status === "expired" || status === "revoked";
  const canEdit = Boolean(parsedState.doc && isLatest && !readOnly && !livePaused);

  const handleSave = async (overwriteNewer = false) => {
    if (saving || !canvasRef.current || !parsedState.doc || !canEdit) return;
    setSaving(true);
    try {
      const clientId = canvasRef.current.getClientId() ?? undefined;
      const saved = await diagramsApi.saveVersion(artifact.artifact_id, {
        title: parsedState.doc.title,
        description: parsedState.doc.description,
        elements: canvasRef.current.getElements(),
        app_state: canvasRef.current.getAppState(),
        post_message: false,
        base_version: artifact.version ?? 1,
        overwrite_newer: overwriteNewer,
        ...(clientId ? { sender_client_id: clientId } : {}),
      });
      canvasRef.current.notifySavedVersion(saved.artifact_id, saved.document.elements);
      setDirty(false);
      setConflict(null);
      toast.success(`Saved "${saved.title}" as v${saved.version}`);
      if (saved.warnings?.length) {
        for (const w of saved.warnings) toast.warning(w);
      }
      onSaved?.({
        ...artifact,
        artifact_id: saved.artifact_id,
        series_id: saved.series_id,
        version: saved.version,
        title: saved.title,
        created_at: saved.created_at,
      });
      onSelectVersion?.(saved.artifact_id);
    } catch (err) {
      const c = parseDiagramVersionConflict(err);
      if (c) {
        setConflict(c);
      } else {
        toast.error((err as Error).message || "Could not save diagram version.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRemoteVersion = useCallback(
    (ev: RemoteVersionEvent) => {
      if (ev.artifact_id && ev.artifact_id !== artifact.artifact_id) {
        toast.info(`Updated to v${ev.version}${ev.saved_by_name ? ` by ${ev.saved_by_name}` : ""}`);
        onSelectVersion?.(ev.artifact_id);
      }
    },
    [artifact.artifact_id, onSelectVersion],
  );

  const uniqueCount = useMemo(() => new Set(collabs.map((c) => c.principal_id)).size, [collabs]);

  if (parsedState.error || !parsedState.doc) {
    return (
      <div className="dg-canvas-embedded" data-testid="embedded-diagram-panel">
        <div className="alert-box" style={{ margin: 14 }}>
          {parsedState.error || "Could not load diagram."}
        </div>
        <div style={{ padding: "0 14px" }}>
          <Button size="sm" variant="outline" onClick={() => navigateToDiagram(artifact.artifact_id)}>
            <ExternalLink size={12} />
            Open in full canvas
          </Button>
        </div>
      </div>
    );
  }

  const pillText = !isLatest
    ? "Historical (read-only)"
    : status === "connected"
      ? "Live sync"
      : status === "expired"
        ? "Session expired"
        : status === "paused"
          ? "Live sync paused"
          : status === "revoked"
            ? "Access ended"
            : "Syncing…";

  return (
    <div className="dg-canvas-embedded" data-testid="embedded-diagram-panel">
      <div className="dg-canvas-embedded-bar">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="dg-live-pill">
            <span className={`dg-live-dot ${isLatest ? status : "offline"}`} />
            {pillText}
          </span>
          {isLatest && uniqueCount > 0 && (
            <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5 }}>
              <Users size={12} />
              {uniqueCount} active
            </span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Button
            size="sm"
            variant={dirty ? "accent" : "outline"}
            disabled={saving || !dirty || !canEdit}
            onClick={() => void handleSave(false)}
          >
            <Save size={12} />
            {saving ? "Saving…" : `Save v${(artifact.version ?? 1) + 1}`}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigateToDiagram(artifact.artifact_id)}
            title="Open full-screen collaborative canvas"
          >
            <ExternalLink size={12} />
            Full canvas
          </Button>
        </div>
      </div>

      {conflict && (
        <div className="dg-conflict-banner" role="alert">
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <AlertTriangle size={14} />
            <span>{conflict.message}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {conflict.diagram_id && conflict.version && (
              <Button size="sm" variant="outline" onClick={() => onSelectVersion?.(conflict.diagram_id!)}>
                Open v{conflict.version}
              </Button>
            )}
            {!conflict.opaque && conflict.version && (
              <Button size="sm" variant="accent" onClick={() => void handleSave(true)} disabled={saving}>
                Save mine as v{conflict.version + 1}
              </Button>
            )}
          </div>
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        <Suspense
          fallback={
            <div className="office-loading">
              <span className="dot running" />
              <span>Loading Excalidraw canvas…</span>
            </div>
          }
        >
          <LazyDiagramCanvas
            ref={canvasRef}
            diagramId={artifact.artifact_id}
            seriesId={artifact.series_id || artifact.artifact_id}
            initialDocument={parsedState.doc}
            readOnly={!canEdit}
            liveEnabled={isLatest}
            compact
            onDirtyChange={setDirty}
            onSelectionChange={onSelectionChange}
            onCollaboratorsChange={setCollabs}
            onStatusChange={setStatus}
            onRemoteVersion={handleRemoteVersion}
          />
        </Suspense>
      </div>
    </div>
  );
});
