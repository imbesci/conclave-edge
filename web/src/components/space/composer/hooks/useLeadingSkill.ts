import type { SpaceDetail, Skill, Artifact } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { type Dispatch, type SetStateAction, useMemo, useEffect } from "react";
import type { AgentRole } from "../composer-types";

type UseLeadingSkillOptions = {
  space: SpaceDetail | undefined;
  skills: Skill[];
  files: Artifact[];
  canSkills: boolean;
  stagedArtifacts: Artifact[];
  setAttachmentNotice: Dispatch<SetStateAction<string>>;
  setHiddenFrom: Dispatch<SetStateAction<{ principal_id: string; display_name: string }[]>>;
  willAskAgent: boolean;
  effectiveRole: AgentRole;
};
export function useLeadingSkill({
  space,
  skills,
  files,
  canSkills,
  stagedArtifacts,
  setAttachmentNotice,
  setHiddenFrom,
  willAskAgent,
  effectiveRole,
}: UseLeadingSkillOptions) {
  const stagedArtifactIdsKey = useMemo(
    () => stagedArtifacts.map((a) => a.artifact_id).join(","),
    [stagedArtifacts],
  );
  const peopleKey = useMemo(
    () => (space?.people ?? []).map((p) => `${p.principal_id}:${p.display_name}`).join(","),
    [space?.people],
  );
  const filesKey = useMemo(() => files.map((f) => f.artifact_id).join(","), [files]);
  useEffect(() => {
    if (!space?.space_id || space.kind === "personal" || !stagedArtifactIdsKey) {
      setAttachmentNotice("");
      setHiddenFrom([]);
      return;
    }
    let cancelled = false;
    const ids = stagedArtifactIdsKey.split(",");
    void reviewApi
      .address(space.space_id, {
        text: "",
        to: willAskAgent ? "agent" : "people",
        role: effectiveRole,
        artifact_ids: ids,
      })
      .then((res) => {
        if (cancelled) return;
        setAttachmentNotice(res.attachment_notice || "");
        setHiddenFrom(res.hidden_from ?? []);
      })
      .catch(() => {
        if (cancelled) return;
        setAttachmentNotice("");
        setHiddenFrom([]);
      });
    return () => {
      cancelled = true;
    };
  }, [
    space?.space_id,
    space?.kind,
    space?.current_epoch,
    peopleKey,
    filesKey,
    stagedArtifactIdsKey,
    willAskAgent,
    effectiveRole,
  ]);
  const matchLeadingSkill = (trimmed: string): { skill: Skill; extraNote: string } | undefined => {
    if (!canSkills || !trimmed.startsWith("/") || !willAskAgent) return undefined;
    const slugMatch = /^\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i.exec(trimmed);
    if (!slugMatch) return undefined;
    const matched = skills.find((s) => s.enabled && s.slug.toLowerCase() === slugMatch[1]!.toLowerCase());
    if (!matched) return undefined;
    return { skill: matched, extraNote: slugMatch[2]?.trim() ?? "" };
  };
  return matchLeadingSkill;
}
