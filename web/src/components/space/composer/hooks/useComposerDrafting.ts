import { previewAudience } from "@/lib/review/audience";
import { type ForwardedRef, useMemo, useState } from "react";
import type { SpaceComposerHandle, AgentRole } from "../composer-types";
import type { SpaceComposerProps } from "../space-composer-props";
import { useComposerDraft } from "./useComposerDraft";
import { useComposerState } from "./useComposerState";
import { useLeadingSkill } from "./useLeadingSkill";

export function useComposerDrafting(
  props: SpaceComposerProps,
  ref: ForwardedRef<SpaceComposerHandle>,
  composerState: ReturnType<typeof useComposerState>,
) {
  const {
    canSandboxPython,
    canSkills,
    isCompact,
    isPersonal,
    memberCount,
    draftKey,
    audience,
    setAudience,
    chooseAudience,
    draftKeyRef,
    draft,
    setDraft,
    setStagedFiles,
    stagedArtifacts,
    setStagedArtifacts,
    setSkillNote,
    setCheckAnswer,
    askAgentRef,
    setAttachmentNotice,
    hiddenFrom,
    setHiddenFrom,
    prevFilesIdsRef,
    activeSkill,
    setActiveSkill,
    setSkillValues,
  } = composerState;
  const { me, space, skills, files, onTypingChange } = props;
  const composerDraft = useComposerDraft({
    me,
    space,
    skills,
    files,
    onTypingChange,
    ref,
    canSkills,
    isCompact,
    isPersonal,
    memberCount,
    draftKey,
    audience,
    setAudience,
    chooseAudience,
    draftKeyRef,
    draft,
    setDraft,
    setStagedFiles,
    setStagedArtifacts,
    setSkillNote,
    setCheckAnswer,
    askAgentRef,
    setAttachmentNotice,
    hiddenFrom,
    setHiddenFrom,
    prevFilesIdsRef,
    activeSkill,
    setActiveSkill,
    setSkillValues,
  });
  const { role } = composerDraft;
  const effectiveAudience = useMemo(
    () => previewAudience(draft, isPersonal ? "agent" : audience, role, space?.kind, space?.people ?? []),
    [draft, isPersonal, audience, role, space?.kind, space?.people],
  );
  const willAskAgent = effectiveAudience.to === "agent";
  const rawRole: AgentRole = effectiveAudience.role ?? role;
  const effectiveRole: AgentRole = rawRole === "analyst" && !canSandboxPython ? "lead" : rawRole;
  const matchLeadingSkill = useLeadingSkill({
    space,
    skills,
    files,
    canSkills,
    stagedArtifacts,
    setAttachmentNotice,
    setHiddenFrom,
    willAskAgent,
    effectiveRole,
  });
  const [steerMode, setSteerMode] = useState<"steer" | "follow_up">("steer");
  return {
    composerDraft,
    effectiveAudience,
    willAskAgent,
    effectiveRole,
    matchLeadingSkill,
    steerMode,
    setSteerMode,
  };
}
