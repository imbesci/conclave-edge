import type { SpaceDetail, Artifact, Skill } from "@/lib/api";
import { type Draft, removeSent } from "@/lib/rooms/drafts";
import type { AudienceMode } from "@/lib/review/review-types";
import { type RefObject, type Dispatch, type SetStateAction, useState } from "react";
import { useComposerDraft } from "./useComposerDraft";
import type { AgentRole, SteerFallbackPayload } from "../composer-types";

type UseMessageSubmitOptions = {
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
  checkAnswer: boolean;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  composerDraft: ReturnType<typeof useComposerDraft>;
  willAskAgent: boolean;
  effectiveRole: AgentRole;
  matchLeadingSkill: (trimmed: string) => { skill: Skill; extraNote: string } | undefined;
  steerMode: "steer" | "follow_up";
};
export function useMessageSubmit({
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
}: UseMessageSubmitOptions) {
  const { setSuggest, signalTyping, openSkillForm } = composerDraft;

  const [steering, setSteering] = useState(false);
  const submitMessage = async () => {
    const trimmed = draft.trim();
    if (!trimmed && stagedFiles.length === 0) return;
    if (!space || sending || uploading || steering) return;
    const key = draftKeyRef.current;
    const sent: Draft = { text: draft, files: stagedFiles, artifacts: stagedArtifacts };
    const selectedTo: AudienceMode = isPersonal ? "agent" : audience;
    const skillMatch = matchLeadingSkill(trimmed);

    if (activeTaskId && willAskAgent && trimmed && stagedFiles.length === 0) {
      setSteering(true);
      try {
        const ok = await onSteer(trimmed, steerMode, {
          to: selectedTo,
          asAgent: true,
          role: effectiveRole,
          stagedArtifacts,
          checkAnswer: willAskAgent && checkAnswer,
          skillMatch:
            skillMatch && !(skillMatch.skill.parameters.length > 0 && !skillMatch.extraNote)
              ? skillMatch
              : undefined,
        });
        if (ok === true) {
          removeSent(key, { ...sent, artifacts: [] });
          signalTyping(false);
        }
        if (ok !== "ended") return;
      } finally {
        setSteering(false);
      }
    }

    if (skillMatch) {
      const { skill: matched, extraNote } = skillMatch;
      if (matched.parameters.length > 0 && !extraNote) {
        openSkillForm(matched);
        setDraft("");
        return;
      }
      const ok = await onRunSkill({
        skill: matched,
        values: {},
        extraNote,
        files: stagedFiles,
        existingArtifactIds: stagedArtifacts.map((a) => a.artifact_id),
      });
      if (ok) {
        removeSent(key, sent);
        signalTyping(false);
      }
      return;
    }

    signalTyping(false);
    const ok = await onSend({
      text: trimmed,
      to: selectedTo,
      asAgent: willAskAgent,
      role: effectiveRole,
      files: stagedFiles,
      stagedArtifacts,
      existingArtifactIds: stagedArtifacts.map((a) => a.artifact_id),
      checkAnswer: willAskAgent && checkAnswer,
    });
    if (ok) removeSent(key, sent);
    if (ok && draftKeyRef.current === key) {
      setSuggest(null);
      setCheckAnswer(false);
    }
  };
  return { steering, submitMessage };
}
