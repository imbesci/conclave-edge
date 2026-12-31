import { AlertTriangle, ArrowLeft, Loader2 } from "lucide-react";

import { type DiagramVersionItem, type DiagramDetail } from "@/lib/diagrams/diagram-types";
import type { FeatureViewProps } from "@/lib/account/features";
import { Button } from "@/components/ui/Button";
import { DiagramConflictBanner, DG_BANNER_CLS } from "../card/DiagramConflictBanner";
import { DiagramHeader } from "./DiagramHeader";
import { AskAgentForm } from "./AskAgentForm";
import { DiagramWorkspace } from "./DiagramWorkspace";
import { SaveDiagramDialog } from "./SaveDiagramDialog";
import { OldVersionBanner, NewerVersionBanner } from "./DiagramVersionBanners";
import { useDiagramDocument } from "./hooks/useDiagramDocument";
import { useDiagramPeople } from "./hooks/useDiagramPeople";

type DiagramPageProps = {
  props: FeatureViewProps & { diagramId: string };
  diagramDocument: ReturnType<typeof useDiagramDocument>;
  detail: DiagramDetail;
  diagramPeople: ReturnType<typeof useDiagramPeople>;
  latestVersionObj: DiagramVersionItem;
};

type DiagramHeadProps = {
  props: DiagramPageProps["props"];
  diagramDocument: DiagramPageProps["diagramDocument"];
  detail: DiagramDetail;
  diagramPeople: DiagramPageProps["diagramPeople"];
};

function DiagramHead({ props, diagramDocument, detail, diagramPeople }: DiagramHeadProps) {
  const { me, navigate } = props;
  const {
    dirty,
    setDirty,
    selectedElements,
    titleDraft,
    setTitleDraft,
    isOldVersion,
    connStatus,
    canEditLive,
    canvasRef,
    setSaveOpen,
    diagramVersions,
  } = diagramDocument;
  const { diagramAgent, uniquePeopleOnline, openCommentsCount, commentsOpen, setCommentsOpen } =
    diagramPeople;
  const { saving, handleRestoreVersion } = diagramVersions;
  return (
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
  );
}

type DiagramWorkAreaProps = {
  props: DiagramPageProps["props"];
  diagramDocument: DiagramPageProps["diagramDocument"];
  detail: DiagramDetail;
  diagramPeople: DiagramPageProps["diagramPeople"];
};

function DiagramWorkArea({ props, diagramDocument, detail, diagramPeople }: DiagramWorkAreaProps) {
  const { me, navigate } = props;
  const {
    setDirty,
    setSelectedElements,
    diagramDetail,
    isOldVersion,
    setConnStatus,
    canEditLive,
    canvasRef,
  } = diagramDocument;
  const { setCollaborators, commentsOpen, setCommentsOpen, reconnectKey, diagramAgent } = diagramPeople;
  const { handleRemoteVersion, setScopeToSelection } = diagramAgent;
  return (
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
  );
}

function DiagramPage({ props, diagramDocument, detail, diagramPeople, latestVersionObj }: DiagramPageProps) {
  const {
    selectedElements,
    conflict,
    diagramDetail,
    isOldVersion,
    connStatus,
    canEditLive,
    postToRoom,
    setPostToRoom,
    saveOpen,
    setSaveOpen,
    saveNote,
    setSaveNote,
    diagramVersions,
  } = diagramDocument;
  const { diagramAgent, setReconnectKey } = diagramPeople;
  const { navigate } = props;
  const { loadDiagram } = diagramDetail;
  const { saving, handleSaveVersion, handleRestoreVersion } = diagramVersions;
  const { agentOpen } = diagramAgent;
  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--bg)]" data-testid="diagram-workspace">
      <DiagramHead
        props={props}
        diagramDocument={diagramDocument}
        detail={detail}
        diagramPeople={diagramPeople}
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

      <DiagramWorkArea
        props={props}
        diagramDocument={diagramDocument}
        detail={detail}
        diagramPeople={diagramPeople}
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

export function DiagramView(props: FeatureViewProps & { diagramId: string }) {
  const { diagramId, navigate } = props;
  const diagramDocument = useDiagramDocument(diagramId, navigate);
  const { detail, loading, error, diagramDetail } = diagramDocument;
  const { comments } = diagramDetail;
  const diagramPeople = useDiagramPeople(navigate, diagramDocument, comments);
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
    <DiagramPage
      props={props}
      diagramDocument={diagramDocument}
      detail={detail}
      diagramPeople={diagramPeople}
      latestVersionObj={latestVersionObj}
    />
  );
}
