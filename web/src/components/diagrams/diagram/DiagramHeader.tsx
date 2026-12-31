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

type DiagramTitleBarProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  setDirty: Dispatch<SetStateAction<boolean>>;
  detail: DiagramDetail;
  titleDraft: string;
  setTitleDraft: Dispatch<SetStateAction<string>>;
  isOldVersion: boolean;
  connStatus: DiagramLiveStatus;
  canEditLive: boolean;
  uniquePeopleOnline: DiagramCollaboratorWire[];
};
export function DiagramTitleBar({
  me,
  navigate,
  setDirty,
  detail,
  titleDraft,
  setTitleDraft,
  isOldVersion,
  connStatus,
  canEditLive,
  uniquePeopleOnline,
}: DiagramTitleBarProps) {
  return (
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
    <header className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--card)] px-3.5 py-2 max-[740px]:gap-1.5 max-[740px]:px-2.5 max-[740px]:py-1.5">
      <DiagramTitleBar
        me={me}
        navigate={navigate}
        setDirty={setDirty}
        detail={detail}
        titleDraft={titleDraft}
        setTitleDraft={setTitleDraft}
        isOldVersion={isOldVersion}
        connStatus={connStatus}
        canEditLive={canEditLive}
        uniquePeopleOnline={uniquePeopleOnline}
      />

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
    </header>
  );
}
