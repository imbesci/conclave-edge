import { type SpaceDetail, type Artifact, api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import type { RoomFileItem } from "@/lib/grids/grid-types";
import { type RefObject, type Dispatch, type SetStateAction, useRef, useEffect } from "react";
import { toast } from "sonner";
import { useFileRow } from "./useFileRow";

type UseAsideActionsOptions = {
  space: SpaceDetail;
  onOpenArtifact: (artifactId: string) => void;
  onAttachArtifactToSandbox: (artifact: Artifact) => void;
  onMemoriesChanged: () => void;
  onDeleteMemory: ((memoryId: string) => Promise<void>) | undefined;
  onRemoveScenario: (artifact: Artifact) => Promise<void>;
  onBindingsChanged: () => void;
  closed: boolean;
  canSandboxPython: boolean;
  asideScrollRef: RefObject<HTMLDivElement | null>;
  calcHeadingRef: RefObject<HTMLSpanElement | null>;
  removingScenarioId: string | null;
  setRemovingScenarioId: Dispatch<SetStateAction<string | null>>;
  fileTextStates: Map<string, RoomFileItem>;
};

export function useAsideActions({
  space,
  onOpenArtifact,
  onAttachArtifactToSandbox,
  onMemoriesChanged,
  onDeleteMemory,
  onRemoveScenario,
  onBindingsChanged,
  closed,
  canSandboxPython,
  asideScrollRef,
  calcHeadingRef,
  removingScenarioId,
  setRemovingScenarioId,
  fileTextStates,
}: UseAsideActionsOptions) {
  const deletePin = async (memoryId: string) => {
    if (onDeleteMemory) {
      await onDeleteMemory(memoryId);
      return;
    }
    try {
      await api.deleteMemory(space.space_id, memoryId);
      onMemoriesChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove pinned note");
    }
  };

  const removeScenario = async (sc: Artifact) => {
    if (removingScenarioId) return;
    const title = sc.title || sc.name;
    const ok = await confirmDialog({
      title: `Remove “${title}” from this room?`,
      body: "It will be removed from this room and agents here will no longer be able to use this room copy. Library calculators and exported Excel files are not removed.",
      confirm: "Remove",
      danger: true,
    });
    if (!ok) return;
    setRemovingScenarioId(sc.artifact_id);
    try {
      await onRemoveScenario(sc);
      window.requestAnimationFrame(() => {
        const nextCard = asideScrollRef.current?.querySelector<HTMLButtonElement>(
          ".sidecard-calc-card .link-cover",
        );
        (nextCard ?? calcHeadingRef.current)?.focus();
      });
    } catch (err) {
      toast.error((err as Error).message || "Could not remove calculator");
    } finally {
      setRemovingScenarioId(null);
    }
  };

  const confirmLink = async (bindingId: string, externalUserId: string) => {
    try {
      await api.confirmChannelLink(bindingId, externalUserId);
      toast.success("External channel identity linked");
      onBindingsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not confirm link");
    }
  };

  const cancelPrefetchRef = useRef<((abortInflight?: boolean) => void) | null>(null);
  const prefetchingIdRef = useRef<string | null>(null);
  useEffect(() => () => cancelPrefetchRef.current?.(true), []);

  const renderFileRow = useFileRow({
    space,
    onOpenArtifact,
    onAttachArtifactToSandbox,
    closed,
    canSandboxPython,
    fileTextStates,
    cancelPrefetchRef,
    prefetchingIdRef,
  });
  return { deletePin, removeScenario, confirmLink, renderFileRow };
}
