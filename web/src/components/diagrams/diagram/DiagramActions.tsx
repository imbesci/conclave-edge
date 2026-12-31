import { Menu, MenuItem } from "@/components/ui/Menu";
import { Button } from "@/components/ui/Button";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { DiagramDetail } from "@/lib/diagrams/diagram-types";
import { ChevronDown, Download, Maximize2, MessageSquare, RotateCcw, Save, Sparkles } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import type { DiagramCanvasHandle } from "../canvas/diagram-canvas-types";
import { useDiagramAgent } from "./useDiagramAgent";

type DiagramActionsProps = {
  dirty: boolean;
  detail: DiagramDetail;
  selectedElements: SelectedDiagramElement[];
  isOldVersion: boolean;
  canEditLive: boolean;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
  setSaveOpen: Dispatch<SetStateAction<boolean>>;
  saving: boolean;
  handleRestoreVersion: () => Promise<void>;
  diagramAgent: ReturnType<typeof useDiagramAgent>;
  openCommentsCount: number;
  commentsOpen: boolean;
  setCommentsOpen: Dispatch<SetStateAction<boolean>>;
};

export function DiagramActions({
  dirty,
  detail,
  selectedElements,
  isOldVersion,
  canEditLive,
  canvasRef,
  setSaveOpen,
  saving,
  handleRestoreVersion,
  diagramAgent,
  openCommentsCount,
  commentsOpen,
  setCommentsOpen,
}: DiagramActionsProps) {
  const { agentOpen, setAgentOpen, handleExport } = diagramAgent;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 max-[740px]:w-full max-[740px]:flex-nowrap max-[740px]:gap-1.5 max-[740px]:overflow-x-auto max-[740px]:pb-px max-[740px]:[scrollbar-width:none] max-[740px]:[&::-webkit-scrollbar]:hidden max-[740px]:[&>*]:shrink-0">
      <Button
        size="sm"
        variant="ghost"
        onClick={() => canvasRef.current?.zoomToFit()}
        title="Fit diagram to view"
      >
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
  );
}
