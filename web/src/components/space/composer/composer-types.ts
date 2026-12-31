import type { Artifact, Skill, SpaceDetail } from "@/lib/api";
import type { AudienceMode } from "@/lib/review/review-types";
import { useComposerDraft } from "./hooks/useComposerDraft";
import { useSuggestionPicker } from "./hooks/useSuggestionPicker";
import type { Dispatch, SetStateAction, RefObject } from "react";
import type { FileSource } from "@/lib/files/file-sources";

export type AgentRole = "lead" | "analyst" | "researcher" | "reviewer";

export type SteerFallbackPayload = {
  to: AudienceMode;
  asAgent: boolean;
  role: AgentRole;
  stagedArtifacts: Artifact[];
  checkAnswer?: boolean;
  skillMatch?: { skill: Skill; extraNote: string };
};

export type SpaceComposerHandle = {
  stageFiles: (list: FileList | File[]) => void;
  stageArtifactForSandbox: (artifact: Artifact) => void;
  setPromptAndFocus: (prompt: string, role?: AgentRole) => void;
  startSkill: (skill: Skill) => void;
  restoreDraft: (draft: ComposerDraftToRestore) => void;
  dismissEscape: () => boolean;
};
export type SuggestKind = "mention" | "skill" | "file";
export type SuggestItem = {
  kind: SuggestKind;
  key: string;
  label: string;
  detail: string;
  insert: string;
  skill?: Skill;
  artifact?: Artifact;
};
export type UseComposerKeyDownOptions = {
  enterToSend: boolean;
  composerDraft: ReturnType<typeof useComposerDraft>;
  submitMessage: () => Promise<void>;
};
export type SuggestionListProps = {
  suggestionPicker: ReturnType<typeof useSuggestionPicker>;
};
export type AudienceBarProps = {
  chooseAudience: (next: AudienceMode) => void;
  willAskAgent: boolean;
  audienceStatus: string;
};
export type AskAgentToggleProps = {
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  signalTyping: (active: boolean) => void;
  detectSuggest: (value: string, cursor: number) => void;
  willAskAgent: boolean;
  handleKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  placeholder: string;
};
export type ComposerFilePickerProps = {
  space: SpaceDetail;
  onFilesBrought: (() => void) | undefined;
  sources: FileSource[];
  reloadSources: () => Promise<void>;
  stageArtifactForSandbox: (artifact: Artifact) => void;
  setPicking: Dispatch<SetStateAction<boolean>>;
};

export type MessageToSend = {
  text: string;
  to: AudienceMode;
  asAgent: boolean;
  role: AgentRole;
  files: File[];
  stagedArtifacts: Artifact[];
  existingArtifactIds: string[];
  checkAnswer?: boolean;
};

export type SkillRunToSend = {
  skill: Skill;
  values: Record<string, string>;
  extraNote: string;
  files: File[];
  existingArtifactIds: string[];
};

export type ComposerDraftToRestore = {
  text?: string;
  files?: File[];
  artifacts?: Artifact[];
  to?: AudienceMode;
  role?: AgentRole;
  checkAnswer?: boolean;
};
