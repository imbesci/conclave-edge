import { type ArtifactComment, api } from "@/lib/api";
import { diagramsApi, triggerBlobDownload } from "@/lib/diagrams/diagrams-api";
import { type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { type DiagramDetail, type DiagramVersionConflict } from "@/lib/diagrams/diagram-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { type RefObject, type Dispatch, type SetStateAction, useCallback, useState } from "react";
import { toast } from "sonner";
import type { DiagramCanvasHandle, RemoteVersionEvent } from "../canvas/diagram-canvas-types";

type UseDiagramAgentOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  shownIdRef: RefObject<string | null>;
  detail: DiagramDetail | null;
  setDetail: Dispatch<SetStateAction<DiagramDetail | null>>;
  titleDraft: string;
  setTitleDraft: Dispatch<SetStateAction<string>>;
  setConflict: Dispatch<SetStateAction<DiagramVersionConflict | null>>;
  selectedElements: SelectedDiagramElement[];
  comments: ArtifactComment[];
  isOldVersion: boolean;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
};
type UseAgentRequestOptions = {
  detail: DiagramDetail | null;
  titleDraft: string;
  selectedElements: SelectedDiagramElement[];
  comments: ArtifactComment[];
  isOldVersion: boolean;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
  setAgentOpen: Dispatch<SetStateAction<boolean>>;
};

function useAgentRequest({
  detail,
  titleDraft,
  selectedElements,
  comments,
  isOldVersion,
  canvasRef,
  setAgentOpen,
}: UseAgentRequestOptions) {
  const [agentPrompt, setAgentPrompt] = useState("");
  const [agentBusy, setAgentBusy] = useState(false);
  const [scopeToSelection, setScopeToSelection] = useState(true);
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
    const slug =
      (titleDraft || detail.title || "diagram")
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
        triggerBlobDownload(
          new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
          `${slug}-v${detail.version}.svg`,
        );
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
  return {
    agentPrompt,
    setAgentPrompt,
    agentBusy,
    scopeToSelection,
    setScopeToSelection,
    handleAskAgent,
    handleExport,
  };
}

export function useDiagramAgent({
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
}: UseDiagramAgentOptions) {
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
  const [agentOpen, setAgentOpen] = useState(false);
  const {
    agentPrompt,
    setAgentPrompt,
    agentBusy,
    scopeToSelection,
    setScopeToSelection,
    handleAskAgent,
    handleExport,
  } = useAgentRequest({
    detail,
    titleDraft,
    selectedElements,
    comments,
    isOldVersion,
    canvasRef,
    setAgentOpen,
  });
  return {
    handleRemoteVersion,
    agentOpen,
    setAgentOpen,
    agentPrompt,
    setAgentPrompt,
    agentBusy,
    scopeToSelection,
    setScopeToSelection,
    handleAskAgent,
    handleExport,
  };
}
