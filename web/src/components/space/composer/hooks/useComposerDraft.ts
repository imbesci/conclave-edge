import type { SpaceDetail, Skill, Artifact } from "@/lib/api";
import type { AudienceMode } from "@/lib/review/review-types";
import {
  type ForwardedRef,
  type Dispatch,
  type SetStateAction,
  type RefObject,
  useState,
  useImperativeHandle,
} from "react";
import type { SpaceComposerHandle, SuggestKind, AgentRole, SuggestItem } from "../composer-types";
import { useComposerInput } from "./useComposerInput";
import { useDraftRestore } from "./useDraftRestore";
import { useSkillStart } from "./useSkillStart";
import { useSuggestionPicker } from "./useSuggestionPicker";
import { useSuggestions } from "./useSuggestions";

type UseComposerDraftOptions = {
  me: string;
  space: SpaceDetail | undefined;
  skills: Skill[];
  files: Artifact[];
  onTypingChange: ((typing: boolean) => void) | undefined;
  ref: ForwardedRef<SpaceComposerHandle>;
  canSkills: boolean;
  isCompact: boolean;
  isPersonal: boolean;
  memberCount: number;
  draftKey: string;
  audience: AudienceMode;
  setAudience: Dispatch<SetStateAction<AudienceMode>>;
  chooseAudience: (next: AudienceMode) => void;
  draftKeyRef: RefObject<string>;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  setStagedFiles: Dispatch<SetStateAction<File[]>>;
  setStagedArtifacts: Dispatch<SetStateAction<Artifact[]>>;
  setSkillNote: Dispatch<SetStateAction<string>>;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  askAgentRef: RefObject<boolean>;
  setAttachmentNotice: Dispatch<SetStateAction<string>>;
  hiddenFrom: { principal_id: string; display_name: string }[];
  setHiddenFrom: Dispatch<SetStateAction<{ principal_id: string; display_name: string }[]>>;
  prevFilesIdsRef: RefObject<Set<string>>;
  activeSkill: Skill | null;
  setActiveSkill: Dispatch<SetStateAction<Skill | null>>;
  setSkillValues: Dispatch<SetStateAction<Record<string, string>>>;
};

function useDraftInput({
  me,
  space,
  files,
  onTypingChange,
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
  setHiddenFrom,
  prevFilesIdsRef,
  activeSkill,
  setActiveSkill,
  setSkillValues,
}: UseComposerDraftOptions) {
  const suggestions = useSuggestions({
    files,
    draftKey,
    setDraft,
    setStagedFiles,
    setStagedArtifacts,
    draftKeyRef,
    setCheckAnswer,
    askAgentRef,
    setAttachmentNotice,
    setHiddenFrom,
    prevFilesIdsRef,
    setActiveSkill,
    setSkillValues,
    setSkillNote,
  });
  const { suggest, setSuggest } = suggestions;
  const composerInput = useComposerInput({
    me,
    space,
    onTypingChange,
    isCompact,
    isPersonal,
    memberCount,
    audience,
    setAudience,
    chooseAudience,
    draft,
    setStagedFiles,
    setStagedArtifacts,
    askAgentRef,
  });
  const { textareaRef } = composerInput;
  const [role, setRole] = useState<AgentRole>("lead");
  const skillStart = useSkillStart({
    space,
    isPersonal,
    chooseAudience,
    draft,
    setDraft,
    askAgentRef,
    setActiveSkill,
    setSkillValues,
    setSkillNote,
    setSuggest,
    textareaRef,
    setRole,
  });
  const draftRestore = useDraftRestore({
    isPersonal,
    chooseAudience,
    setDraft,
    setStagedFiles,
    setStagedArtifacts,
    setCheckAnswer,
    activeSkill,
    setActiveSkill,
    suggest,
    setSuggest,
    textareaRef,
    setRole,
  });
  return { suggestions, composerInput, role, setRole, skillStart, draftRestore };
}

export function useComposerDraft(options: UseComposerDraftOptions): {
  suggest: { kind: SuggestKind; start: number; query: string } | null;
  setSuggest: Dispatch<SetStateAction<{ kind: SuggestKind; start: number; query: string } | null>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  signalTyping: (active: boolean) => void;
  stageFiles: (list: FileList | File[]) => void;
  stageArtifactForSandbox: (artifact: Artifact) => void;
  role: AgentRole;
  setRole: Dispatch<SetStateAction<AgentRole>>;
  openSkillForm: (skill: Skill) => void;
  skillFormRef: RefObject<HTMLFormElement | null>;
  toolsOpen: boolean;
  setToolsOpen: Dispatch<SetStateAction<boolean>>;
  modeOpen: boolean;
  setModeOpen: Dispatch<SetStateAction<boolean>>;
  suggestionPicker: {
    suggestIdx: number;
    setSuggestIdx: Dispatch<SetStateAction<number>>;
    detectSuggest: (value: string, cursor: number) => void;
    suggestItems: SuggestItem[];
    applySuggest: (item: SuggestItem) => void;
  };
} {
  const { me, space, skills, files, ref, canSkills, audience, draft, setDraft, hiddenFrom } = options;
  const { suggestions, composerInput, role, setRole, skillStart, draftRestore } = useDraftInput(options);
  const { suggest, setSuggest } = suggestions;
  const { textareaRef, signalTyping, stageFiles, stageArtifactForSandbox } = composerInput;
  const { setPromptAndFocus, openSkillForm, skillFormRef, startSkill } = skillStart;
  const { restoreDraft, toolsOpen, setToolsOpen, modeOpen, setModeOpen, dismissEscape } = draftRestore;
  useImperativeHandle(
    ref,
    () => ({
      stageFiles,
      stageArtifactForSandbox,
      setPromptAndFocus,
      startSkill,
      restoreDraft,
      dismissEscape,
    }),
    [stageFiles, stageArtifactForSandbox, setPromptAndFocus, startSkill, restoreDraft, dismissEscape],
  );
  const suggestionPicker = useSuggestionPicker({
    me,
    space,
    skills,
    files,
    canSkills,
    audience,
    draft,
    setDraft,
    hiddenFrom,
    suggest,
    setSuggest,
    textareaRef,
    stageArtifactForSandbox,
    openSkillForm,
  });
  return {
    suggest,
    setSuggest,
    textareaRef,
    signalTyping,
    stageFiles,
    stageArtifactForSandbox,
    role,
    setRole,
    openSkillForm,
    skillFormRef,
    toolsOpen,
    setToolsOpen,
    modeOpen,
    setModeOpen,
    suggestionPicker,
  };
}
