import { type Artifact, api } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import { type RefObject, type Dispatch, type SetStateAction, useState } from "react";
import type { MountedHandle } from "../office-viewer-types";

type UseOfficeSaveOptions = {
  spaceId: string;
  artifactId: string;
  fileName: string;
  version: number;
  onSaved: (created: Artifact) => void;
  updateDirty: (val: boolean) => void;
  mountRef: RefObject<HTMLDivElement | null>;
  handleRef: RefObject<MountedHandle | undefined>;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setSaveConflict: Dispatch<SetStateAction<{ reason: string; artifactId?: string; version?: number } | null>>;
  setEditMode: Dispatch<SetStateAction<boolean>>;
  setSaveStatus: Dispatch<SetStateAction<string | null>>;
};
export function useOfficeSave({
  spaceId,
  artifactId,
  fileName,
  version,
  onSaved,
  updateDirty,
  mountRef,
  handleRef,
  setSaveError,
  setSaveConflict,
  setEditMode,
  setSaveStatus,
}: UseOfficeSaveOptions) {
  const [saving, setSaving] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  const saveNewVersion = async (onlyIfLatest = true) => {
    if (!handleRef.current?.exportBytes || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaveConflict(null);
    setSaveStatus(null);
    mountRef.current?.toggleAttribute("inert", true);
    try {
      const blob = await handleRef.current.exportBytes();
      if (!blob || blob.size === 0) {
        throw new Error("Document is still loading or cannot be serialized yet.");
      }
      const created = await api.saveArtifactVersion(
        spaceId,
        artifactId,
        blob,
        fileName,
        saveNote.trim(),
        true,
        onlyIfLatest,
      );
      setSaveNote("");
      updateDirty(false);
      setSaveStatus(`Saved as v${created.version ?? version + 1}.`);
      setEditMode(false);
      onSaved(created);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.detail?.error === "newer_version") {
        setSaveConflict({
          reason: err.detail.reason || "Someone saved a newer version while you were editing.",
          artifactId: err.detail.artifact_id,
          version: err.detail.version,
        });
      } else {
        setSaveError((err as Error).message || "Could not save new version.");
      }
    } finally {
      mountRef.current?.toggleAttribute("inert", false);
      setSaving(false);
    }
  };
  return { saving, saveNote, setSaveNote, saveNewVersion };
}
