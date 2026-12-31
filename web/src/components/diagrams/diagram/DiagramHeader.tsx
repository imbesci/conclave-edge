import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Person } from "@/lib/api";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { DiagramLiveStatus, DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import type { DiagramDetail } from "@/lib/diagrams/diagram-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { ifDiscardable } from "@/lib/interface/unsaved-guard";
import { dateTime } from "@/lib/format/times";
import { ArrowLeft, Users } from "lucide-react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { LiveStatusPill } from "../card/LiveStatusPill";
import type { DiagramCanvasHandle } from "../canvas/diagram-canvas-types";
import { DiagramActions } from "./DiagramActions";
import { useDiagramAgent } from "./useDiagramAgent";
import { WorkspaceHeader } from "@/components/ui/WorkspaceHeader";

type DiagramMetaProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  detail: DiagramDetail;
  isOldVersion: boolean;
  connStatus: DiagramLiveStatus;
  uniquePeopleOnline: DiagramCollaboratorWire[];
};
function DiagramMeta({
  me,
  navigate,
  detail,
  isOldVersion,
  connStatus,
  uniquePeopleOnline,
}: DiagramMetaProps) {
  return (
    <>
      {detail.versions.length > 1 ? (
        <select
          aria-label="Diagram version"
          className="version-select !h-7 !max-w-[78px] !text-[12px]"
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
      <span className="ws-hide-sm">
        <LiveStatusPill isLatest={!isOldVersion} status={connStatus} hideLabelOnMobile />
      </span>
      {!isOldVersion && uniquePeopleOnline.length > 0 && (
        <div
          className="ws-hide-lg inline-flex items-center gap-1 max-[900px]:hidden"
          aria-label="Active collaborators"
        >
          <Users size={12} className="text-muted-foreground" />
          {uniquePeopleOnline.slice(0, 4).map((c) => (
            <span
              key={c.principal_id}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-2 py-0.5 text-[11.5px] font-medium text-foreground"
            >
              <span className="size-1.5 rounded-full" style={{ background: c.color.stroke }} />
              {c.principal_id === me.principal_id ? `${c.display_name} (you)` : c.display_name}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

type DiagramHeaderProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  dirty: boolean;
  setDirty: Dispatch<SetStateAction<boolean>>;
  selectedElements: SelectedDiagramElement[];
  detail: DiagramDetail;
  titleDraft: string;
  setTitleDraft: Dispatch<SetStateAction<string>>;
  isOldVersion: boolean;
  connStatus: DiagramLiveStatus;
  canEditLive: boolean;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
  setSaveOpen: Dispatch<SetStateAction<boolean>>;
  saving: boolean;
  handleRestoreVersion: () => Promise<void>;
  diagramAgent: ReturnType<typeof useDiagramAgent>;
  uniquePeopleOnline: DiagramCollaboratorWire[];
  openCommentsCount: number;
  commentsOpen: boolean;
  setCommentsOpen: Dispatch<SetStateAction<boolean>>;
};
export function DiagramHeader({
  me,
  navigate,
  dirty,
  setDirty,
  selectedElements,
  detail,
  titleDraft,
  setTitleDraft,
  isOldVersion,
  connStatus,
  canEditLive,
  canvasRef,
  setSaveOpen,
  saving,
  handleRestoreVersion,
  diagramAgent,
  uniquePeopleOnline,
  openCommentsCount,
  commentsOpen,
  setCommentsOpen,
}: DiagramHeaderProps) {
  return (
    <WorkspaceHeader
      leading={
        <Button
          size="icon"
          variant="ghost"
          className="hidden shrink-0 max-[740px]:inline-flex"
          onClick={() => ifDiscardable(() => navigate({ view: "space", spaceId: detail.space_id }))}
          title={`Back to ${detail.space_name}`}
          aria-label={`Back to ${detail.space_name}`}
        >
          <ArrowLeft size={16} />
        </Button>
      }
      breadcrumbs={[
        { label: "Diagrams", onClick: () => ifDiscardable(() => navigate({ view: "diagrams" })) },
        {
          label: detail.space_name,
          title: `Open ${detail.space_name}`,
          onClick: () => ifDiscardable(() => navigate({ view: "space", spaceId: detail.space_id })),
        },
      ]}
      title={
        <input
          aria-label="Diagram title"
          className="w-full min-w-0 max-w-[260px] rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[15px] font-semibold tracking-[-0.015em] text-foreground transition-colors hover:border-border focus:border-ring focus:bg-background focus:outline-hidden max-[740px]:flex-1 max-[740px]:max-w-none"
          value={titleDraft}
          disabled={!canEditLive}
          onChange={(e) => {
            setTitleDraft(e.target.value);
            setDirty(true);
          }}
        />
      }
      meta={
        <DiagramMeta
          me={me}
          navigate={navigate}
          detail={detail}
          isOldVersion={isOldVersion}
          connStatus={connStatus}
          uniquePeopleOnline={uniquePeopleOnline}
        />
      }
      actions={
        <DiagramActions
          dirty={dirty}
          detail={detail}
          selectedElements={selectedElements}
          isOldVersion={isOldVersion}
          canEditLive={canEditLive}
          canvasRef={canvasRef}
          setSaveOpen={setSaveOpen}
          saving={saving}
          handleRestoreVersion={handleRestoreVersion}
          diagramAgent={diagramAgent}
          openCommentsCount={openCommentsCount}
          commentsOpen={commentsOpen}
          setCommentsOpen={setCommentsOpen}
        />
      }
    />
  );
}
