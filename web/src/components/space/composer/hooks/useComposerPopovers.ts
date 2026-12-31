import type { AudienceMode, ReviewRole } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, type RefObject, useEffect, useRef, useMemo } from "react";
import type { SuggestKind } from "../composer-types";

type UseComposerPopoversOptions = {
  activeTaskId: string | null | undefined;
  isCompact: boolean;
  isPersonal: boolean;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  setSuggest: Dispatch<SetStateAction<{ kind: SuggestKind; start: number; query: string } | null>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  setToolsOpen: Dispatch<SetStateAction<boolean>>;
  setModeOpen: Dispatch<SetStateAction<boolean>>;
  setSuggestIdx: Dispatch<SetStateAction<number>>;
  effectiveAudience: {
    to: AudienceMode;
    role: ReviewRole | null;
    triggeredByMention: boolean;
    mentions: string[];
  };
  willAskAgent: boolean;
  steerMode: "steer" | "follow_up";
  activeMode: string;
};
type UseComposerPopoverFocusOptions = {
  activeTaskId: string | null | undefined;
  isCompact: boolean;
  isPersonal: boolean;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  setSuggest: Dispatch<SetStateAction<{ kind: SuggestKind; start: number; query: string } | null>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  setToolsOpen: Dispatch<SetStateAction<boolean>>;
  setModeOpen: Dispatch<SetStateAction<boolean>>;
  setSuggestIdx: Dispatch<SetStateAction<number>>;
  effectiveAudience: {
    to: AudienceMode;
    role: ReviewRole | null;
    triggeredByMention: boolean;
    mentions: string[];
  };
  willAskAgent: boolean;
  steerMode: "steer" | "follow_up";
  activeMode: string;
};

type UsePopoverOpeningOptions = {
  activeTaskId: string | null | undefined;
  isCompact: boolean;
  isPersonal: boolean;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  willAskAgent: boolean;
  steerMode: "steer" | "follow_up";
};

function usePopoverOpening({
  activeTaskId,
  isCompact,
  isPersonal,
  textareaRef,
  willAskAgent,
  steerMode,
}: UsePopoverOpeningOptions) {
  const hadTextareaFocusRef = useRef(false);
  const openedByTouchRef = useRef(false);
  const skipFocusRestoreRef = useRef(false);
  const handlePopoverOpenChange = (setter: (open: boolean) => void) => (next: boolean) => {
    if (next) {
      hadTextareaFocusRef.current = document.activeElement === textareaRef.current;
      skipFocusRestoreRef.current = false;
    } else {
      openedByTouchRef.current = false;
    }
    setter(next);
  };
  const handlePopoverOpenAutoFocus = (e: Event) => {
    if (hadTextareaFocusRef.current || openedByTouchRef.current) {
      e.preventDefault();
    }
    openedByTouchRef.current = false;
  };
  const handlePopoverCloseAutoFocus = (e: Event) => {
    if (hadTextareaFocusRef.current) {
      e.preventDefault();
      hadTextareaFocusRef.current = false;
      if (!skipFocusRestoreRef.current) {
        textareaRef.current?.focus();
      }
      skipFocusRestoreRef.current = false;
    }
  };
  const placeholder = isCompact
    ? activeTaskId && willAskAgent
      ? steerMode === "follow_up"
        ? "Queue a follow-up…"
        : "Steer the agent…"
      : willAskAgent
        ? "Ask anything…"
        : "Message teammates…"
    : activeTaskId && willAskAgent
      ? steerMode === "follow_up"
        ? "Queue a follow-up for after this run…"
        : "Steer the live agent…"
      : isPersonal
        ? "Ask anything, / for skills, or # for files…"
        : willAskAgent
          ? "Ask the agent, / for skills, or # for files…"
          : "Message teammates, or @agent to ask…";
  return {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    placeholder: placeholder as
      | "Queue a follow-up…"
      | "Steer the agent…"
      | "Ask anything…"
      | "Message teammates…"
      | "Queue a follow-up for after this run…"
      | "Steer the live agent…"
      | "Ask anything, / for skills, or # for files…"
      | "Ask the agent, / for skills, or # for files…"
      | "Message teammates, or @agent to ask…",
  };
}

function usePopoverHandlers({
  activeTaskId,
  isCompact,
  isPersonal,
  draft,
  setDraft,
  setSuggest,
  textareaRef,
  setSuggestIdx,
  effectiveAudience,
  willAskAgent,
  steerMode,
  activeMode,
}: UseComposerPopoverFocusOptions) {
  const {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    placeholder,
  } = usePopoverOpening({ activeTaskId, isCompact, isPersonal, textareaRef, willAskAgent, steerMode });

  const openSlashSkills = () => {
    const trimmed = draft.trim();
    if (trimmed === "/") {
      if (draft !== "/") setDraft("/");
      setSuggest((prev) => (prev?.kind === "skill" ? null : { kind: "skill", start: 0, query: "" }));
      setSuggestIdx(0);
      textareaRef.current?.focus();
      return;
    }
    if (/(?:^|\s)\/\s*$/.test(draft)) {
      const normalized = draft.replace(/\/\s+$/, "/");
      if (normalized !== draft) setDraft(normalized);
      const slashIdx = normalized.lastIndexOf("/");
      setSuggest((prev) => (prev?.kind === "skill" ? null : { kind: "skill", start: slashIdx, query: "" }));
      setSuggestIdx(0);
      textareaRef.current?.focus();
      return;
    }
    const next = trimmed ? `${draft.trimEnd()} /` : "/";
    setDraft(next);
    setSuggest({ kind: "skill", start: next.length - 1, query: "" });
    setSuggestIdx(0);
    textareaRef.current?.focus();
  };
  const audienceStatus = useMemo(() => {
    if (effectiveAudience.triggeredByMention) {
      return "Mentioning the agent will ask it to answer";
    }
    if (willAskAgent) {
      return activeMode === "Auto"
        ? "The agent will answer in this room"
        : `The agent will answer in this room · ${activeMode}`;
    }
    if (effectiveAudience.mentions.length > 0) {
      return `Messaging teammates (will notify ${effectiveAudience.mentions.map((m) => `@${m}`).join(", ")}) — the agent won't answer`;
    }
    return "Messaging teammates — the agent won't answer";
  }, [effectiveAudience, willAskAgent, activeMode]);
  return {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    placeholder: placeholder as
      | "Queue a follow-up…"
      | "Steer the agent…"
      | "Ask anything…"
      | "Message teammates…"
      | "Queue a follow-up for after this run…"
      | "Steer the live agent…"
      | "Ask anything, / for skills, or # for files…"
      | "Ask the agent, / for skills, or # for files…"
      | "Message teammates, or @agent to ask…",
    openSlashSkills,
    audienceStatus,
  };
}

function useComposerPopoverFocus(options: UseComposerPopoverFocusOptions): {
  openedByTouchRef: RefObject<boolean>;
  skipFocusRestoreRef: RefObject<boolean>;
  handlePopoverOpenChange: (setter: (open: boolean) => void) => (next: boolean) => void;
  handlePopoverOpenAutoFocus: (e: Event) => void;
  handlePopoverCloseAutoFocus: (e: Event) => void;
  placeholder:
    | "Queue a follow-up…"
    | "Steer the agent…"
    | "Ask anything…"
    | "Message teammates…"
    | "Queue a follow-up for after this run…"
    | "Steer the live agent…"
    | "Ask anything, / for skills, or # for files…"
    | "Ask the agent, / for skills, or # for files…"
    | "Message teammates, or @agent to ask…";
  openSlashSkills: () => void;
  audienceStatus: string;
} {
  const { setToolsOpen, setModeOpen, willAskAgent } = options;
  useEffect(() => {
    if (!willAskAgent) {
      setToolsOpen(false);
      setModeOpen(false);
    }
  }, [willAskAgent]);
  const {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    placeholder,
    openSlashSkills,
    audienceStatus,
  } = usePopoverHandlers(options);

  return {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    placeholder,
    openSlashSkills,
    audienceStatus,
  };
}

export function useComposerPopovers({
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
}: UseComposerPopoversOptions): {
  openedByTouchRef: RefObject<boolean>;
  skipFocusRestoreRef: RefObject<boolean>;
  handlePopoverOpenChange: (setter: (open: boolean) => void) => (next: boolean) => void;
  handlePopoverOpenAutoFocus: (e: Event) => void;
  handlePopoverCloseAutoFocus: (e: Event) => void;
  placeholder:
    | "Queue a follow-up…"
    | "Steer the agent…"
    | "Ask anything…"
    | "Message teammates…"
    | "Queue a follow-up for after this run…"
    | "Steer the live agent…"
    | "Ask anything, / for skills, or # for files…"
    | "Ask the agent, / for skills, or # for files…"
    | "Message teammates, or @agent to ask…";
  openSlashSkills: () => void;
  audienceStatus: string;
} {
  const {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    placeholder,
    openSlashSkills,
    audienceStatus,
  } = useComposerPopoverFocus({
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
  return {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    placeholder,
    openSlashSkills,
    audienceStatus,
  };
}
