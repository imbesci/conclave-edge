import { type ArtifactDetail, type ArtifactComment, type Person, api } from "@/lib/api";
import { diagramsApi } from "@/lib/diagrams/diagrams-api";
import { type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { type DiagramDetail, type DiagramVersionConflict } from "@/lib/diagrams/diagram-types";
import { type Dispatch, type SetStateAction, type RefObject, useState, useCallback, useEffect } from "react";

type UseDiagramDetailOptions = {
  diagramId: string;
  setDirty: Dispatch<SetStateAction<boolean>>;
  shownIdRef: RefObject<string | null>;
  loadSeqRef: RefObject<number>;
  detail: DiagramDetail | null;
  setDetail: Dispatch<SetStateAction<DiagramDetail | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setTitleDraft: Dispatch<SetStateAction<string>>;
  setConflict: Dispatch<SetStateAction<DiagramVersionConflict | null>>;
  setSelectedElements: Dispatch<SetStateAction<SelectedDiagramElement[]>>;
};
export function useDiagramDetail({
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
}: UseDiagramDetailOptions) {
  const [artifactDetail, setArtifactDetail] = useState<ArtifactDetail | null>(null);
  const [comments, setComments] = useState<ArtifactComment[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const loadDiagram = useCallback(async (id: string) => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await diagramsApi.get(id);
      if (loadSeqRef.current !== seq) return;
      if (shownIdRef.current !== data.diagram_id) {
        setArtifactDetail(null);
        setComments([]);
      }
      shownIdRef.current = data.diagram_id;
      setDetail(data);
      setTitleDraft(data.title);
      setDirty(false);
      setConflict(null);
      setSelectedElements([]);
      void api
        .space(data.space_id)
        .then((sp) => {
          if (loadSeqRef.current === seq) setPeople(sp.people ?? []);
        })
        .catch(() => undefined);
      void api
        .artifactDetail(data.space_id, data.artifact_id)
        .then((ad) => {
          if (loadSeqRef.current !== seq) return;
          setArtifactDetail(ad);
          setComments(ad.comments ?? []);
        })
        .catch(() => undefined);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      setError((err as Error).message || "Could not open this diagram.");
    } finally {
      if (loadSeqRef.current === seq) setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (shownIdRef.current === diagramId && detail) return;
    void loadDiagram(diagramId);
  }, [diagramId, detail, loadDiagram]);
  const refreshComments = useCallback(async () => {
    if (!detail) return;
    const seq = loadSeqRef.current;
    try {
      const ad = await api.artifactDetail(detail.space_id, detail.artifact_id, { fresh: true });
      if (loadSeqRef.current !== seq) return;
      setArtifactDetail(ad);
      setComments(ad.comments ?? []);
    } catch {}
  }, [detail]);
  return { artifactDetail, comments, people, loadDiagram, refreshComments };
}
