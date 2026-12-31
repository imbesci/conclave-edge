import type { DiagramDetail, DiagramVersionConflict } from "@/lib/diagrams/diagram-types";
import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { registerUnsavedSource } from "@/lib/interface/unsaved-guard";
import type { AppRoute } from "@/lib/navigation/route-types";
import { useRef, useState, useEffect } from "react";
import type { DiagramConnectionStatus, DiagramCanvasHandle } from "../../canvas/diagram-canvas-types";
import { useDiagramDetail } from "../useDiagramDetail";
import { useDiagramVersions } from "../useDiagramVersions";

export function useDiagramDocument(
  diagramId: string,
  navigate: (route: AppRoute, replace?: boolean) => void,
) {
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
  const isOldVersion = Boolean(detail && detail.diagram_id !== detail.latest_diagram_id);
  const [connStatus, setConnStatus] = useState<DiagramConnectionStatus>("connecting");
  const livePaused = connStatus === "paused" || connStatus === "expired" || connStatus === "revoked";
  const canEditLive = Boolean(detail?.can_edit && !isOldVersion && !livePaused);
  const [postToRoom, setPostToRoom] = useState(true);
  const canvasRef = useRef<DiagramCanvasHandle>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  const diagramVersions = useDiagramVersions({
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
  return {
    dirty,
    setDirty,
    selectedElements,
    setSelectedElements,
    shownIdRef,
    detail,
    setDetail,
    loading,
    error,
    titleDraft,
    setTitleDraft,
    conflict,
    setConflict,
    diagramDetail,
    isOldVersion,
    connStatus,
    setConnStatus,
    canEditLive,
    postToRoom,
    setPostToRoom,
    canvasRef,
    saveOpen,
    setSaveOpen,
    saveNote,
    setSaveNote,
    diagramVersions,
  };
}
