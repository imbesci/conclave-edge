import type { ArtifactComment } from "@/lib/api";
import type { DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import type { AppRoute } from "@/lib/navigation/route-types";
import { useState, useMemo } from "react";
import { useDiagramAgent } from "../useDiagramAgent";
import { useDiagramDocument } from "./useDiagramDocument";

export function useDiagramPeople(
  navigate: (route: AppRoute, replace?: boolean) => void,
  diagramDocument: ReturnType<typeof useDiagramDocument>,
  comments: ArtifactComment[],
) {
  const {
    selectedElements,
    shownIdRef,
    detail,
    setDetail,
    titleDraft,
    setTitleDraft,
    setConflict,
    isOldVersion,
    canvasRef,
  } = diagramDocument;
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
  return {
    diagramAgent,
    setCollaborators,
    uniquePeopleOnline,
    openCommentsCount,
    commentsOpen,
    setCommentsOpen,
    reconnectKey,
    setReconnectKey,
  };
}
