import { diagramsApi, parseDiagramVersionConflict } from "@/lib/diagrams/diagrams-api";
import { type DiagramDetail, type DiagramVersionConflict } from "@/lib/diagrams/diagram-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { type Dispatch, type SetStateAction, type RefObject, useState } from "react";
import { toast } from "sonner";
import type { DiagramCanvasHandle } from "../canvas/diagram-canvas-types";

type UseDiagramVersionsOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  setDirty: Dispatch<SetStateAction<boolean>>;
  shownIdRef: RefObject<string | null>;
  detail: DiagramDetail | null;
  setDetail: Dispatch<SetStateAction<DiagramDetail | null>>;
  titleDraft: string;
  setTitleDraft: Dispatch<SetStateAction<string>>;
  setConflict: Dispatch<SetStateAction<DiagramVersionConflict | null>>;
  isOldVersion: boolean;
  canvasRef: RefObject<DiagramCanvasHandle | null>;
  setSaveOpen: Dispatch<SetStateAction<boolean>>;
  saveNote: string;
  setSaveNote: Dispatch<SetStateAction<string>>;
  postToRoom: boolean;
};
export function useDiagramVersions({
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
}: UseDiagramVersionsOptions) {
  const [saving, setSaving] = useState(false);
  const handleSaveVersion = async (overwriteNewer = false) => {
    if (!detail || saving || isOldVersion) return;
    setSaving(true);
    try {
      const elements = canvasRef.current?.getElements() ?? detail.document.elements;
      const appState = canvasRef.current?.getAppState() ?? detail.document.appState;
      const clientId = canvasRef.current?.getClientId() ?? undefined;
      const created = await diagramsApi.saveVersion(detail.diagram_id, {
        title: titleDraft.trim() || detail.title,
        description: detail.description,
        elements,
        app_state: appState,
        note: saveNote.trim(),
        post_message: postToRoom,
        base_version: detail.version,
        overwrite_newer: overwriteNewer,
        ...(clientId ? { sender_client_id: clientId } : {}),
      });
      shownIdRef.current = created.diagram_id;
      setDetail(created);
      setTitleDraft(created.title);
      canvasRef.current?.notifySavedVersion(created.diagram_id, created.document.elements);
      setDirty(false);
      setSaveOpen(false);
      setSaveNote("");
      setConflict(null);
      toast.success(`Saved v${created.version}`);
      if (created.warnings?.length) {
        for (const w of created.warnings) toast.warning(w);
      }
      navigate({ view: "diagram", diagramId: created.diagram_id }, true);
    } catch (err) {
      const c = parseDiagramVersionConflict(err);
      if (c) {
        setConflict(c);
        setSaveOpen(false);
      } else {
        toast.error((err as Error).message || "Could not save diagram version.");
      }
    } finally {
      setSaving(false);
    }
  };
  const handleRestoreVersion = async () => {
    if (!detail || saving || !isOldVersion) return;
    setSaving(true);
    try {
      const clientId = canvasRef.current?.getClientId() ?? undefined;
      const restored = await diagramsApi.saveVersion(detail.diagram_id, {
        restore_version: true,
        note: `Restored from v${detail.version}`,
        post_message: true,
        ...(clientId ? { sender_client_id: clientId } : {}),
      });
      shownIdRef.current = restored.diagram_id;
      setDetail(restored);
      setTitleDraft(restored.title);
      setDirty(false);
      setConflict(null);
      toast.success(`Restored v${detail.version} as v${restored.version}`);
      navigate({ view: "diagram", diagramId: restored.diagram_id }, true);
    } catch (err) {
      const c = parseDiagramVersionConflict(err);
      if (c) {
        setConflict(c);
      } else {
        toast.error((err as Error).message || "Could not restore this version.");
      }
    } finally {
      setSaving(false);
    }
  };
  return { saving, handleSaveVersion, handleRestoreVersion };
}
