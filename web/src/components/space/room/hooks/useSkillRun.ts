import { type ThreadModelPref, type Skill, api } from "@/lib/api";
import { sentFilesCache } from "@/lib/rooms/pending-sends/pending-store";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { toast } from "sonner";

type UseSkillRunOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  newerCursorRef: RefObject<string | null>;
  modelPref: ThreadModelPref;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  refreshSpaceData: (sid: string) => Promise<void>;
  jumpToLatest: () => Promise<void>;
  setSending: Dispatch<SetStateAction<boolean>>;
};
export function useSkillRun({
  spaceId,
  onRefreshSpaces,
  newerCursorRef,
  modelPref,
  scrollToBottom,
  lastSpaceIdRef,
  refreshSpaceData,
  jumpToLatest,
  setSending,
}: UseSkillRunOptions) {
  const handleRunSkill = async (payload: {
    skill: Skill;
    values: Record<string, string>;
    extraNote: string;
    files: File[];
    existingArtifactIds: string[];
  }): Promise<boolean> => {
    setSending(true);
    try {
      const artifactIds = [...payload.existingArtifactIds];
      for (const f of payload.files) {
        const before = sentFilesCache.get(f);
        if (before && before.spaceId === spaceId && !before.post) {
          artifactIds.push(before.artifactId);
          continue;
        }
        const up = await api.uploadFile(spaceId, f, { postMessage: false });
        sentFilesCache.set(f, { spaceId, post: false, artifactId: up.artifact_id });
        artifactIds.push(up.artifact_id);
      }
      await api.runSkill(payload.skill.skill_id, {
        space_id: spaceId,
        values: payload.values,
        extra_note: payload.extraNote || undefined,
        artifact_ids: artifactIds.length ? artifactIds : undefined,
        model_id: modelPref.modelId,
        thinking_level: modelPref.thinkingLevel,
      });
      for (const f of payload.files) sentFilesCache.delete(f);
      toast.success(`Started /${payload.skill.slug}`);
      if (lastSpaceIdRef.current === spaceId) {
        if (newerCursorRef.current !== null) {
          await jumpToLatest();
        } else {
          void refreshSpaceData(spaceId);
          scrollToBottom(true);
        }
      }
      onRefreshSpaces();
      return true;
    } catch (err) {
      toast.error((err as Error).message || "Could not use the skill");
      return false;
    } finally {
      setSending(false);
    }
  };
  return handleRunSkill;
}
