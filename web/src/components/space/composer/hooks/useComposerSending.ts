import { modeLabel } from "@/lib/agents/agent-modes";
import type { FileSource } from "@/lib/files/file-sources";
import { type Dispatch, type SetStateAction, useEffect, useState, useRef } from "react";
import { MODE_ICONS } from "../composer-constants";
import type { SpaceComposerProps } from "../space-composer-props";
import { useComposerDrafting } from "./useComposerDrafting";
import { useComposerKeyDown } from "./useComposerKeyDown";
import { useComposerPopovers } from "./useComposerPopovers";
import { useComposerState } from "./useComposerState";
import { useComposerSubmit } from "./useComposerSubmit";

type UseComposerSendingOptions = {
  props: SpaceComposerProps;
  composerState: ReturnType<typeof useComposerState>;
  sources: FileSource[];
  composerDrafting: ReturnType<typeof useComposerDrafting>;
  setSuggestIdx: Dispatch<SetStateAction<number>>;
};
function useComposerControls(
  props: SpaceComposerProps,
  composerState: ReturnType<typeof useComposerState>,
  sources: FileSource[],
  composerDrafting: ReturnType<typeof useComposerDrafting>,
) {
  const {
    enterToSend,
    canExternalSources,
    canSkills,
    canVerification,
    isCompact,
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
  } = composerState;
  const { composerDraft, willAskAgent, effectiveRole, matchLeadingSkill, steerMode } = composerDrafting;
  const { space, skills, activeTaskId, sending, uploading, onSend, onSteer, onRunSkill } = props;
  const { setToolsOpen, setModeOpen } = composerDraft;
  const composerSubmit = useComposerSubmit({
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
  });
  const { submitMessage } = composerSubmit;
  const handleKeyDown = useComposerKeyDown({
    enterToSend,
    composerDraft,
    submitMessage,
  });
  const activeMode = modeLabel(effectiveRole);
  const ActiveModeIcon = MODE_ICONS[effectiveRole];
  const hasEnabledSkills = canSkills && skills.some((s) => s.enabled);
  const hasInput = Boolean(draft.trim() || stagedFiles.length > 0);
  const hasCompactMenuExtras =
    (canExternalSources && sources.length > 0) ||
    (willAskAgent && hasEnabledSkills) ||
    (willAskAgent && canVerification && !activeTaskId);
  useEffect(() => {
    if (!isCompact) {
      setToolsOpen(false);
      setModeOpen(false);
    }
  }, [isCompact]);
  return {
    activeTaskId,
    composerSubmit,
    handleKeyDown,
    activeMode,
    ActiveModeIcon,
    hasEnabledSkills,
    hasInput,
    hasCompactMenuExtras,
  };
}
export function useComposerSending({
  props,
  composerState,
  sources,
  composerDrafting,
  setSuggestIdx,
}: UseComposerSendingOptions) {
  const {
    activeTaskId,
    composerSubmit,
    handleKeyDown,
    activeMode,
    ActiveModeIcon,
    hasEnabledSkills,
    hasInput,
    hasCompactMenuExtras,
  } = useComposerControls(props, composerState, sources, composerDrafting);
  const { isCompact, isPersonal, draft, setDraft } = composerState;
  const { effectiveAudience, willAskAgent, steerMode, composerDraft } = composerDrafting;
  const { setSuggest, textareaRef, setToolsOpen, setModeOpen } = composerDraft;
  const composerPopovers = useComposerPopovers({
    activeTaskId,
    isCompact,
    isPersonal,
    draft,
    setDraft,
    setSuggest,
    textareaRef,
    setToolsOpen,
    setModeOpen,
    setSuggestIdx,
    effectiveAudience,
    willAskAgent,
    steerMode,
    activeMode,
  });
  const [picking, setPicking] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [memoryPreflightOpen, setMemoryPreflightOpen] = useState(false);
  return {
    composerSubmit,
    handleKeyDown,
    activeMode,
    ActiveModeIcon,
    hasEnabledSkills,
    hasInput,
    hasCompactMenuExtras,
    composerPopovers,
    picking,
    setPicking,
    fileInputRef,
    memoryPreflightOpen,
    setMemoryPreflightOpen,
  };
}
