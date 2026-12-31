import type { Artifact, ArtifactVersion } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, useMemo, useCallback } from "react";

type UseVersionSwitchingOptions = {
  artifactId: string;
  onSelectArtifact: (artifactId: string) => void;
  ifDocDiscardable: (proceed: () => void) => void;
  tab: "preview" | "edit" | "changes" | "extracted" | "formulas" | "comments";
  setTab: Dispatch<SetStateAction<"preview" | "edit" | "changes" | "extracted" | "formulas" | "comments">>;
  officeAlive: boolean;
  setOfficeAlive: Dispatch<SetStateAction<boolean>>;
  directEditorAlive: boolean;
  setDirectEditorAlive: Dispatch<SetStateAction<boolean>>;
  setPendingAnchor: Dispatch<SetStateAction<ReviewAnchor | null>>;
  artifact: (Artifact & { space_id: string; epoch: number; label_ids: number[] }) | undefined;
  versions: ArtifactVersion[];
  isOffice: boolean;
  canDirectEdit: boolean;
};
export function useVersionSwitching({
  artifactId,
  onSelectArtifact,
  ifDocDiscardable,
  tab,
  setTab,
  officeAlive,
  setOfficeAlive,
  directEditorAlive,
  setDirectEditorAlive,
  setPendingAnchor,
  artifact,
  versions,
  isOffice,
  canDirectEdit,
}: UseVersionSwitchingOptions) {
  const prevVersion = useMemo(() => {
    if (!artifact || versions.length < 2) return undefined;
    const sorted = [...versions].sort((a, b) => a.version - b.version);
    const idx = sorted.findIndex((v) => v.artifact_id === artifact.artifact_id);
    return idx > 0 ? sorted[idx - 1] : undefined;
  }, [artifact, versions]);
  const handleSwitchTab = useCallback(
    (next: typeof tab, then?: () => void) => {
      if (next === tab) {
        then?.();
        return;
      }
      if (next === "comments") {
        if (isOffice && tab === "preview") setOfficeAlive(true);
        if (canDirectEdit && tab === "edit") setDirectEditorAlive(true);
        setTab("comments");
        then?.();
        return;
      }
      const leavesOffice = isOffice && (tab === "preview" || officeAlive) && next !== "preview";
      const leavesEditor = canDirectEdit && (tab === "edit" || directEditorAlive) && next !== "edit";
      const go = () => {
        if (leavesOffice) setOfficeAlive(false);
        if (leavesEditor) setDirectEditorAlive(false);
        if (next === "preview" && isOffice) setOfficeAlive(true);
        if (next === "edit" && canDirectEdit) setDirectEditorAlive(true);
        setTab(next);
        then?.();
      };
      if (leavesOffice || leavesEditor) ifDocDiscardable(go);
      else go();
    },
    [tab, isOffice, canDirectEdit, officeAlive, directEditorAlive, ifDocDiscardable],
  );
  const handleSwitchVersion = (nextId: string) => {
    if (nextId === artifactId) return;
    ifDocDiscardable(() => {
      setOfficeAlive(false);
      setDirectEditorAlive(false);
      onSelectArtifact(nextId);
    });
  };
  const handleRequestComment = useCallback(
    (anchor: ReviewAnchor) => {
      setPendingAnchor(anchor);
      handleSwitchTab("comments");
    },
    [handleSwitchTab],
  );
  return { prevVersion, handleSwitchTab, handleSwitchVersion, handleRequestComment };
}
