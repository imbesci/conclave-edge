import type { SpaceDetail, Skill } from "@/lib/api";
import type { AudienceMode } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, type RefObject, useCallback, useRef } from "react";
import type { SuggestKind, AgentRole } from "../composer-types";

type UseSkillStartOptions = {
  space: SpaceDetail | undefined;
  isPersonal: boolean;
  chooseAudience: (next: AudienceMode) => void;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  askAgentRef: RefObject<boolean>;
  setActiveSkill: Dispatch<SetStateAction<Skill | null>>;
  setSkillValues: Dispatch<SetStateAction<Record<string, string>>>;
  setSkillNote: Dispatch<SetStateAction<string>>;
  setSuggest: Dispatch<SetStateAction<{ kind: SuggestKind; start: number; query: string } | null>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  setRole: Dispatch<SetStateAction<AgentRole>>;
};
export function useSkillStart({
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
}: UseSkillStartOptions) {
  const setPromptAndFocus = useCallback(
    (prompt: string, nextRole?: AgentRole) => {
      setDraft(prompt);
      if (nextRole) setRole(nextRole);
      if (!isPersonal) chooseAudience("agent");
      askAgentRef.current = !space;
      setSuggest(null);
      window.setTimeout(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(prompt.length, prompt.length);
        }
      }, 0);
    },
    [isPersonal, chooseAudience, space],
  );
  const openSkillForm = useCallback((skill: Skill) => {
    setActiveSkill(skill);
    setSkillValues(Object.fromEntries(skill.parameters.map((p) => [p.name, p.default ?? ""])));
    setSkillNote("");
  }, []);
  const skillFormRef = useRef<HTMLFormElement>(null);
  const startSkill = useCallback(
    (skill: Skill) => {
      if (!skill.parameters.length) {
        setPromptAndFocus(`/${skill.slug} ${draft.replace(/^\s*\/[a-z0-9_-]+(\s+|$)/i, "").trimStart()}`);
        return;
      }
      if (!isPersonal) chooseAudience("agent");
      askAgentRef.current = !space;
      setSuggest(null);
      openSkillForm(skill);
      window.setTimeout(() => skillFormRef.current?.querySelector<HTMLElement>("input, select")?.focus(), 0);
    },
    [draft, setPromptAndFocus, openSkillForm, isPersonal, chooseAudience, space],
  );
  return { setPromptAndFocus, openSkillForm, skillFormRef, startSkill };
}
