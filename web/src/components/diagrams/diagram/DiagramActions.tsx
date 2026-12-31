import { Button } from "@/components/ui/Button";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { DiagramDetail } from "@/lib/diagrams/diagram-types";
import { ChevronDown, Download, Maximize2, MessageSquare, RotateCcw, Save, Sparkles } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import type { DiagramCanvasHandle } from "../canvas/diagram-canvas-types";
import { useDiagramAgent } from "./useDiagramAgent";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";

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
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => canvasRef.current?.zoomToFit()}
        title="Fit diagram to view"
        aria-label="Fit diagram to view"
      >
        <Maximize2 size={13} />
        <span className="ws-hide-md max-[640px]:hidden">Fit</span>
      </Button>
      <Button
        size="sm"
        variant={agentOpen || selectedElements.length > 0 ? "accent" : "outline"}
        onClick={() => setAgentOpen((o) => !o)}
        disabled={!canEditLive}
      >
        <Sparkles size={13} />
        <span className="ws-hide-sm">
          {selectedElements.length > 0 ? `Ask agent (${selectedElements.length})` : "Ask agent"}
        </span>
      </Button>
      <Button
        size="sm"
        variant={commentsOpen ? "secondary" : "outline"}
        onClick={() => setCommentsOpen((o) => !o)}
        aria-label="Comments"
      >
        <MessageSquare size={13} />
        <span className="ws-hide-md max-[640px]:hidden">Comments</span>
        {openCommentsCount ? ` (${openCommentsCount})` : ""}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" aria-label="Download diagram">
            <Download size={13} />
            <span className="ws-hide-md max-[640px]:hidden">Export</span>
            <ChevronDown size={12} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => void handleExport("png")}>
            <Download size={14} /> Download PNG (.png)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void handleExport("jpeg")}>
            <Download size={14} /> Download JPEG (.jpg)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void handleExport("svg")}>
            <Download size={14} /> Download SVG (.svg)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void handleExport("json")}>
            <Download size={14} /> Download raw (.excalidraw)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
    </>
  );
}
