import { ExternalLink, Save, Users } from "lucide-react";
import {
  type Dispatch,
  type ForwardedRef,
  forwardRef,
  lazy,
  type RefObject,
  type SetStateAction,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import type { Artifact } from "@/lib/api";
import { diagramsApi, navigateToDiagram, parseDiagramVersionConflict } from "@/lib/diagrams/diagrams-api";
import { type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { type DiagramLiveStatus, type DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import { type DiagramDocument, type DiagramVersionConflict } from "@/lib/diagrams/diagram-types";
import { registerUnsavedSource } from "@/lib/interface/unsaved-guard";
import { Button } from "../../ui/Button";
import type {
  DiagramCanvasHandle,
  DiagramConnectionStatus,
  RemoteVersionEvent,
} from "../canvas/diagram-canvas-types";
import { LiveStatusPill } from "./LiveStatusPill";
import { DiagramConflictBanner } from "./DiagramConflictBanner";

const LazyDiagramCanvas = lazy(() =>
  import("../canvas/DiagramCanvas").then((m) => ({ default: m.DiagramCanvas })),
);

export type EmbeddedDiagramPanelHandle = {
  hasUnsavedChanges: () => boolean;
  getSelectedElements: () => SelectedDiagramElement[];
  exportPngBlob: () => Promise<Blob>;
  exportJpegBlob: () => Promise<Blob>;
  exportSvgString: () => Promise<string>;
};

type UseEmbeddedDiagramOptions = {
  artifact: Artifact;
  content: string;
  isLatest: boolean;
  readOnly: boolean;
  onSaved: ((created: Artifact) => void) | undefined;
  onSelectVersion: ((artifactId: string) => void) | undefined;
  setDirty: Dispatch<SetStateAction<boolean>>;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
};

type UseDiagramSavingOptions = {
  artifact: Artifact;
  content: string;
  isLatest: boolean;
  readOnly: boolean;
  onSaved: ((created: Artifact) => void) | undefined;
  onSelectVersion: ((artifactId: string) => void) | undefined;
  setDirty: Dispatch<SetStateAction<boolean>>;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
};

function useDiagramSaving({
  artifact,
  content,
  isLatest,
  readOnly,
  onSaved,
  onSelectVersion,
  setDirty,
  canvasRef,
}: UseDiagramSavingOptions): {
  parsedState: { doc: DiagramDocument | null; error: string | null };
  status: DiagramLiveStatus;
  setStatus: Dispatch<SetStateAction<DiagramLiveStatus>>;
  canEdit: boolean;
  saving: boolean;
  conflict: DiagramVersionConflict | null;
  handleSave: (overwriteNewer?: boolean) => Promise<void>;
} {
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
  const [status, setStatus] = useState<DiagramConnectionStatus>(isLatest ? "connecting" : "offline");
  const livePaused = status === "paused" || status === "expired" || status === "revoked";
  const canEdit = Boolean(parsedState.doc && isLatest && !readOnly && !livePaused);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<DiagramVersionConflict | null>(null);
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
  return { parsedState, status, setStatus, canEdit, saving, conflict, handleSave };
}

function useEmbeddedDiagram({
  artifact,
  content,
  isLatest,
  readOnly,
  onSaved,
  onSelectVersion,
  setDirty,
  canvasRef,
}: UseEmbeddedDiagramOptions): {
  parsedState: { doc: DiagramDocument | null; error: string | null };
  status: DiagramLiveStatus;
  setStatus: Dispatch<SetStateAction<DiagramLiveStatus>>;
  canEdit: boolean;
  saving: boolean;
  conflict: DiagramVersionConflict | null;
  handleSave: (overwriteNewer?: boolean) => Promise<void>;
  handleRemoteVersion: (ev: RemoteVersionEvent) => void;
} {
  const { parsedState, status, setStatus, canEdit, saving, conflict, handleSave } = useDiagramSaving({
    artifact,
    content,
    isLatest,
    readOnly,
    onSaved,
    onSelectVersion,
    setDirty,
    canvasRef,
  });
  const handleRemoteVersion = useCallback(
    (ev: RemoteVersionEvent) => {
      if (ev.artifact_id && ev.artifact_id !== artifact.artifact_id) {
        toast.info(`Updated to v${ev.version}${ev.saved_by_name ? ` by ${ev.saved_by_name}` : ""}`);
        onSelectVersion?.(ev.artifact_id);
      }
    },
    [artifact.artifact_id, onSelectVersion],
  );
  return { parsedState, status, setStatus, canEdit, saving, conflict, handleSave, handleRemoteVersion };
}

function useDiagramCanvasRef(ref: ForwardedRef<EmbeddedDiagramPanelHandle>, dirty: boolean) {
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  useEffect(() => {
    return registerUnsavedSource(() =>
      dirtyRef.current ? "You have unsaved diagram edits in this panel." : null,
    );
  }, []);
  const canvasRef = useRef<DiagramCanvasHandle>(null);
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
  return canvasRef;
}

type DiagramPanelHeaderProps = {
  artifact: Artifact;
  isLatest: boolean;
  dirty: boolean;
  status: DiagramLiveStatus;
  canEdit: boolean;
  saving: boolean;
  handleSave: (overwriteNewer?: boolean) => Promise<void>;
  uniqueCount: number;
};

function DiagramPanelHeader({
  artifact,
  isLatest,
  dirty,
  status,
  canEdit,
  saving,
  handleSave,
  uniqueCount,
}: DiagramPanelHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--card)] px-2.5 py-1.5">
      <div className="flex items-center gap-2">
        <LiveStatusPill isLatest={isLatest} status={status} compact />
        {isLatest && uniqueCount > 0 && (
          <span className="lbl inline-flex items-center gap-1 text-[11.5px]">
            <Users size={12} />
            {uniqueCount} active
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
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
  );
}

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
  const [dirty, setDirty] = useState(false);
  const canvasRef = useDiagramCanvasRef(ref, dirty);
  const { parsedState, status, setStatus, canEdit, saving, conflict, handleSave, handleRemoteVersion } =
    useEmbeddedDiagram({
      artifact,
      content,
      isLatest,
      readOnly,
      onSaved,
      onSelectVersion,
      setDirty,
      canvasRef,
    });
  const [collabs, setCollabs] = useState<DiagramCollaboratorWire[]>([]);
  const uniqueCount = useMemo(() => new Set(collabs.map((c) => c.principal_id)).size, [collabs]);
  if (parsedState.error || !parsedState.doc) {
    return (
      <div className="relative flex size-full min-h-[460px] flex-col" data-testid="embedded-diagram-panel">
        <div className="alert-box m-3.5">{parsedState.error || "Could not load diagram."}</div>
        <div className="px-3.5">
          <Button size="sm" variant="outline" onClick={() => navigateToDiagram(artifact.artifact_id)}>
            <ExternalLink size={12} />
            Open in full canvas
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="relative flex size-full min-h-[460px] flex-col" data-testid="embedded-diagram-panel">
      <DiagramPanelHeader
        artifact={artifact}
        isLatest={isLatest}
        dirty={dirty}
        status={status}
        canEdit={canEdit}
        saving={saving}
        handleSave={handleSave}
        uniqueCount={uniqueCount}
      />

      {conflict && (
        <DiagramConflictBanner
          conflict={conflict}
          saving={saving}
          onOpenVersion={(id) => onSelectVersion?.(id)}
          onSaveOverwrite={() => void handleSave(true)}
        />
      )}

      <div className="relative flex-1 min-h-0">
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
