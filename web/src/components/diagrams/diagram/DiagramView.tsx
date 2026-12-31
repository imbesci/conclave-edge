import { AlertTriangle, ArrowLeft, ExternalLink, History, Loader2, RotateCcw } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";

import { type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { type DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import {
  type DiagramVersionItem,
  type DiagramDetail,
  type DiagramVersionConflict,
} from "@/lib/diagrams/diagram-types";
import type { FeatureViewProps } from "@/lib/account/features";
import { registerUnsavedSource } from "@/lib/interface/unsaved-guard";
import { Button } from "@/components/ui/Button";
import { type DiagramCanvasHandle, type DiagramConnectionStatus } from "../canvas/diagram-canvas-types";
import { DiagramConflictBanner, DG_BANNER_CLS } from "../card/DiagramConflictBanner";
import type { AppRoute } from "@/lib/navigation/route-types";
import { useDiagramDetail } from "./useDiagramDetail";
import { useDiagramVersions } from "./useDiagramVersions";
import { useDiagramAgent } from "./useDiagramAgent";
import { DiagramHeader } from "./DiagramHeader";
import { AskAgentForm } from "./AskAgentForm";
import { DiagramWorkspace } from "./DiagramWorkspace";
import { SaveDiagramDialog } from "./SaveDiagramDialog";

type OldVersionBannerProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: DiagramDetail;
  saving: boolean;
  handleRestoreVersion: () => Promise<void>;
  latestVersionObj: DiagramVersionItem;
};

function OldVersionBanner({
  navigate,
  detail,
  saving,
  handleRestoreVersion,
  latestVersionObj,
}: OldVersionBannerProps) {
  return (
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
  );
}

type NewerVersionBannerProps = {
  detail: DiagramDetail;
  loadDiagram: (id: string) => Promise<void>;
  setReconnectKey: Dispatch<SetStateAction<number>>;
};

function NewerVersionBanner({ detail, loadDiagram, setReconnectKey }: NewerVersionBannerProps) {
  return (
    <div className={DG_BANNER_CLS} role="status">
      <div className="flex items-center gap-2">
        <AlertTriangle size={15} />
        <span>
          This diagram was updated and live editing on this view is paused. Refresh to view available
          versions.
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
  );
}

export function DiagramView({ diagramId, me, navigate }: FeatureViewProps & { diagramId: string }) {
  const dirtyRef = useRef(false);
  const [dirty, setDirty] = useState(false);
  dirtyRef.current = dirty;
  useEffect(() => {
    return registerUnsavedSource(() =>
      dirtyRef.current ? "You have unsaved diagram changes. Save a new version or discard them?" : null,
    );
  }, []);
  const [selectedElements, setSelectedElements] = useState<SelectedDiagramElement[]>([]);
  const shownIdRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);
  const [detail, setDetail] = useState<DiagramDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [conflict, setConflict] = useState<DiagramVersionConflict | null>(null);
  const diagramDetail = useDiagramDetail({
    diagramId,
    setDirty,
    shownIdRef,
    loadSeqRef,
    detail,
    setDetail,
    setLoading,
    setError,
    setTitleDraft,
    setConflict,
    setSelectedElements,
  });
  const { comments, loadDiagram } = diagramDetail;
  const isOldVersion = Boolean(detail && detail.diagram_id !== detail.latest_diagram_id);
  const [connStatus, setConnStatus] = useState<DiagramConnectionStatus>("connecting");
  const livePaused = connStatus === "paused" || connStatus === "expired" || connStatus === "revoked";
  const canEditLive = Boolean(detail?.can_edit && !isOldVersion && !livePaused);
  const [postToRoom, setPostToRoom] = useState(true);
  const canvasRef = useRef<DiagramCanvasHandle>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  const { saving, handleSaveVersion, handleRestoreVersion } = useDiagramVersions({
    navigate,
    setDirty,
    shownIdRef,
    detail,
    setDetail,
    titleDraft,
    setTitleDraft,
    setConflict,
    isOldVersion,
    canvasRef,
    setSaveOpen,
    saveNote,
    setSaveNote,
    postToRoom,
  });
  const diagramAgent = useDiagramAgent({
    navigate,
    shownIdRef,
    detail,
    setDetail,
    titleDraft,
    setTitleDraft,
    setConflict,
    selectedElements,
    comments,
    isOldVersion,
    canvasRef,
  });
  const { handleRemoteVersion, agentOpen, setScopeToSelection } = diagramAgent;
  const [collaborators, setCollaborators] = useState<DiagramCollaboratorWire[]>([]);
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
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [reconnectKey, setReconnectKey] = useState(0);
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
      <DiagramHeader
        me={me}
        navigate={navigate}
        dirty={dirty}
        setDirty={setDirty}
        selectedElements={selectedElements}
        detail={detail}
        titleDraft={titleDraft}
        setTitleDraft={setTitleDraft}
        isOldVersion={isOldVersion}
        connStatus={connStatus}
        canEditLive={canEditLive}
        canvasRef={canvasRef}
        setSaveOpen={setSaveOpen}
        saving={saving}
        handleRestoreVersion={handleRestoreVersion}
        diagramAgent={diagramAgent}
        uniquePeopleOnline={uniquePeopleOnline}
        openCommentsCount={openCommentsCount}
        commentsOpen={commentsOpen}
        setCommentsOpen={setCommentsOpen}
      />

      {isOldVersion && (
        <OldVersionBanner
          navigate={navigate}
          detail={detail}
          saving={saving}
          handleRestoreVersion={handleRestoreVersion}
          latestVersionObj={latestVersionObj}
        />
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
        <NewerVersionBanner detail={detail} loadDiagram={loadDiagram} setReconnectKey={setReconnectKey} />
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
        <AskAgentForm selectedElements={selectedElements} diagramAgent={diagramAgent} />
      )}

      <DiagramWorkspace
        me={me}
        navigate={navigate}
        setDirty={setDirty}
        setSelectedElements={setSelectedElements}
        detail={detail}
        diagramDetail={diagramDetail}
        isOldVersion={isOldVersion}
        setConnStatus={setConnStatus}
        canEditLive={canEditLive}
        canvasRef={canvasRef}
        handleRemoteVersion={handleRemoteVersion}
        setScopeToSelection={setScopeToSelection}
        setCollaborators={setCollaborators}
        commentsOpen={commentsOpen}
        setCommentsOpen={setCommentsOpen}
        reconnectKey={reconnectKey}
      />

      {saveOpen && (
        <SaveDiagramDialog
          detail={detail}
          setSaveOpen={setSaveOpen}
          saveNote={saveNote}
          setSaveNote={setSaveNote}
          postToRoom={postToRoom}
          setPostToRoom={setPostToRoom}
          saving={saving}
          handleSaveVersion={handleSaveVersion}
        />
      )}
    </div>
  );
}
