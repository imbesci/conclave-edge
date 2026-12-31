import { CommentsPanel } from "@/components/review/comments/CommentsPanel";
import { Button } from "@/components/ui/Button";
import type { Person, ArtifactDetail } from "@/lib/api";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { DiagramLiveStatus, DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import type { DiagramDetail } from "@/lib/diagrams/diagram-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import { X } from "lucide-react";
import type { Dispatch, SetStateAction, RefObject } from "react";
import type { DiagramCanvasHandle, RemoteVersionEvent } from "../canvas/diagram-canvas-types";
import { DiagramCanvas } from "../canvas/DiagramCanvas";
import { useDiagramDetail } from "./useDiagramDetail";

type DiagramCanvasPaneProps = {
  setDirty: Dispatch<SetStateAction<boolean>>;
  detail: DiagramDetail;
  setSelectedElements: Dispatch<SetStateAction<SelectedDiagramElement[]>>;
  isOldVersion: boolean;
  setConnStatus: Dispatch<SetStateAction<DiagramLiveStatus>>;
  canEditLive: boolean;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
  handleRemoteVersion: (ev: RemoteVersionEvent) => void;
  setScopeToSelection: Dispatch<SetStateAction<boolean>>;
  setCollaborators: Dispatch<SetStateAction<DiagramCollaboratorWire[]>>;
  reconnectKey: number;
};
export function DiagramCanvasPane({
  setDirty,
  detail,
  setSelectedElements,
  isOldVersion,
  setConnStatus,
  canEditLive,
  canvasRef,
  handleRemoteVersion,
  setScopeToSelection,
  setCollaborators,
  reconnectKey,
}: DiagramCanvasPaneProps) {
  return (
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
  );
}
type DiagramCommentsProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: DiagramDetail;
  artifactDetail: ArtifactDetail;
  diagramDetail: ReturnType<typeof useDiagramDetail>;
  setCommentsOpen: Dispatch<SetStateAction<boolean>>;
};
export function DiagramComments({
  me,
  navigate,
  detail,
  artifactDetail,
  diagramDetail,
  setCommentsOpen,
}: DiagramCommentsProps) {
  const { comments, people, refreshComments } = diagramDetail;

  return (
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
  );
}
type DiagramWorkspaceProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setSelectedElements: Dispatch<SetStateAction<SelectedDiagramElement[]>>;
  detail: DiagramDetail;
  diagramDetail: ReturnType<typeof useDiagramDetail>;
  isOldVersion: boolean;
  setConnStatus: Dispatch<SetStateAction<DiagramLiveStatus>>;
  canEditLive: boolean;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
  handleRemoteVersion: (ev: RemoteVersionEvent) => void;
  setScopeToSelection: Dispatch<SetStateAction<boolean>>;
  setCollaborators: Dispatch<SetStateAction<DiagramCollaboratorWire[]>>;
  commentsOpen: boolean;
  setCommentsOpen: Dispatch<SetStateAction<boolean>>;
  reconnectKey: number;
};
export function DiagramWorkspace({
  me,
  navigate,
  setDirty,
  setSelectedElements,
  detail,
  diagramDetail,
  isOldVersion,
  setConnStatus,
  canEditLive,
  canvasRef,
  handleRemoteVersion,
  setScopeToSelection,
  setCollaborators,
  commentsOpen,
  setCommentsOpen,
  reconnectKey,
}: DiagramWorkspaceProps) {
  const { artifactDetail } = diagramDetail;

  return (
    <div className="relative flex flex-1 min-h-0 overflow-hidden">
      <DiagramCanvasPane
        setDirty={setDirty}
        detail={detail}
        setSelectedElements={setSelectedElements}
        isOldVersion={isOldVersion}
        setConnStatus={setConnStatus}
        canEditLive={canEditLive}
        canvasRef={canvasRef}
        handleRemoteVersion={handleRemoteVersion}
        setScopeToSelection={setScopeToSelection}
        setCollaborators={setCollaborators}
        reconnectKey={reconnectKey}
      />

      {commentsOpen && artifactDetail && (
        <DiagramComments
          me={me}
          navigate={navigate}
          detail={detail}
          artifactDetail={artifactDetail}
          diagramDetail={diagramDetail}
          setCommentsOpen={setCommentsOpen}
        />
      )}
    </div>
  );
}
