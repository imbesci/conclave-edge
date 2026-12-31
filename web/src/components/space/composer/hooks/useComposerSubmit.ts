import type { SpaceDetail, Artifact, Skill } from "@/lib/api";
import { type Draft, removeSent } from "@/lib/rooms/drafts";
import type { AudienceMode } from "@/lib/review/review-types";
import { type RefObject, type Dispatch, type SetStateAction, useState } from "react";
import type { AgentRole, SteerFallbackPayload } from "../composer-types";
import { useComposerDraft } from "./useComposerDraft";
import { useMessageSubmit } from "./useMessageSubmit";

type UseComposerSubmitOptions = {
  space: SpaceDetail | undefined;
  activeTaskId: string | null | undefined;
  sending: boolean;
  uploading: boolean;
  onSend: (payload: {
    text: string;
    to: AudienceMode;
    asAgent: boolean;
    role: AgentRole;
    files: File[];
    stagedArtifacts: Artifact[];
    existingArtifactIds: string[];
    checkAnswer?: boolean;
  }) => Promise<boolean>;
  onSteer: (
    text: string,
    mode: "steer" | "follow_up",
    fallback: SteerFallbackPayload,
  ) => Promise<boolean | "ended">;
  onRunSkill: (payload: {
    skill: Skill;
    values: Record<string, string>;
    extraNote: string;
    files: File[];
    existingArtifactIds: string[];
  }) => Promise<boolean>;
  isPersonal: boolean;
  audience: AudienceMode;
  draftKeyRef: RefObject<string>;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  stagedFiles: File[];
  stagedArtifacts: Artifact[];
  skillNote: string;
  setSkillNote: Dispatch<SetStateAction<string>>;
  checkAnswer: boolean;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  activeSkill: Skill | null;
  setActiveSkill: Dispatch<SetStateAction<Skill | null>>;
  skillValues: Record<string, string>;
  setSkillValues: Dispatch<SetStateAction<Record<string, string>>>;
  composerDraft: ReturnType<typeof useComposerDraft>;
  willAskAgent: boolean;
  effectiveRole: AgentRole;
  matchLeadingSkill: (trimmed: string) => { skill: Skill; extraNote: string } | undefined;
  steerMode: "steer" | "follow_up";
};
export function useComposerSubmit({
  space,
  activeTaskId,
  sending,
  uploading,
  onSend,
  onSteer,
  onRunSkill,
  isPersonal,
  audience,
  draftKeyRef,
  draft,
  setDraft,
  stagedFiles,
  stagedArtifacts,
  skillNote,
  setSkillNote,
  checkAnswer,
  setCheckAnswer,
  activeSkill,
  setActiveSkill,
  skillValues,
  setSkillValues,
  composerDraft,
  willAskAgent,
  effectiveRole,
  matchLeadingSkill,
  steerMode,
}: UseComposerSubmitOptions) {
  const { steering, submitMessage } = useMessageSubmit({
    space,
    activeTaskId,
    sending,
    uploading,
    onSend,
    onSteer,
    onRunSkill,
    isPersonal,
    audience,
    draftKeyRef,
    draft,
    setDraft,
    stagedFiles,
    stagedArtifacts,
    checkAnswer,
    setCheckAnswer,
    composerDraft,
    willAskAgent,
    effectiveRole,
    matchLeadingSkill,
    steerMode,
  });
  const [runningSkill, setRunningSkill] = useState(false);
  const submitActiveSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSkill || runningSkill) return;
    const key = draftKeyRef.current;
    const sent: Draft = { text: "", files: stagedFiles, artifacts: stagedArtifacts };
    setRunningSkill(true);
    try {
      const ok = await onRunSkill({
        skill: activeSkill,
        values: skillValues,
        extraNote: skillNote.trim(),
        files: stagedFiles,
        existingArtifactIds: stagedArtifacts.map((a) => a.artifact_id),
      });
      if (ok) removeSent(key, sent);
      if (ok && draftKeyRef.current === key) {
        setActiveSkill(null);
        setSkillValues({});
        setSkillNote("");
      }
    } finally {
      setRunningSkill(false);
    }
  };
  return { steering, submitMessage, runningSkill, submitActiveSkill };
}
