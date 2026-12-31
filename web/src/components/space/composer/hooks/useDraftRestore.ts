import type { Artifact, Skill } from "@/lib/api";
import type { AudienceMode } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, type RefObject, useCallback, useState } from "react";
import type { SuggestKind, AgentRole } from "../composer-types";

type UseDraftRestoreOptions = {
  isPersonal: boolean;
  chooseAudience: (next: AudienceMode) => void;
  setDraft: Dispatch<SetStateAction<string>>;
  setStagedFiles: Dispatch<SetStateAction<File[]>>;
  setStagedArtifacts: Dispatch<SetStateAction<Artifact[]>>;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  activeSkill: Skill | null;
  setActiveSkill: Dispatch<SetStateAction<Skill | null>>;
  suggest: { kind: SuggestKind; start: number; query: string } | null;
  setSuggest: Dispatch<SetStateAction<{ kind: SuggestKind; start: number; query: string } | null>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  setRole: Dispatch<SetStateAction<AgentRole>>;
};
export function useDraftRestore({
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
}: UseDraftRestoreOptions) {
  const restoreDraft = useCallback(
    (incoming: {
      text?: string;
      files?: File[];
      artifacts?: Artifact[];
      to?: AudienceMode;
      role?: AgentRole;
      checkAnswer?: boolean;
    }) => {
      if (!isPersonal && incoming.to) chooseAudience(incoming.to);
      if (incoming.role) setRole(incoming.role);
      if (incoming.checkAnswer !== undefined) setCheckAnswer(Boolean(incoming.checkAnswer));
      if (incoming.text) {
        setDraft((prev) => {
          if (!prev.trim()) return incoming.text!;
          if (prev.trim() === incoming.text!.trim()) return prev;
          return `${incoming.text}\n${prev}`;
        });
      }
      if (incoming.files && incoming.files.length > 0) {
        setStagedFiles((prev) => {
          const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
          const next = [...prev];
          for (const f of incoming.files!) {
            const k = `${f.name}:${f.size}`;
            if (!seen.has(k)) {
              seen.add(k);
              next.push(f);
            }
          }
          return next;
        });
      }
      if (incoming.artifacts && incoming.artifacts.length > 0) {
        setStagedArtifacts((prev) => {
          const seen = new Set(prev.map((a) => a.artifact_id));
          const next = [...prev];
          for (const a of incoming.artifacts!) {
            if (!seen.has(a.artifact_id)) {
              seen.add(a.artifact_id);
              next.push(a);
            }
          }
          return next;
        });
      }
      setSuggest(null);
      window.setTimeout(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      }, 0);
    },
    [isPersonal, chooseAudience],
  );
  const [toolsOpen, setToolsOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const dismissEscape = useCallback((): boolean => {
    if (suggest) {
      setSuggest(null);
      return true;
    }
    if (toolsOpen) {
      setToolsOpen(false);
      return true;
    }
    if (modeOpen) {
      setModeOpen(false);
      return true;
    }
    if (activeSkill) {
      setActiveSkill(null);
      return true;
    }
    return false;
  }, [suggest, toolsOpen, modeOpen, activeSkill]);
  return { restoreDraft, toolsOpen, setToolsOpen, modeOpen, setModeOpen, dismissEscape };
}
