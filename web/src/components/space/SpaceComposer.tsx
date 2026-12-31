import * as Popover from "@radix-ui/react-popover";
import {
  AlertTriangle,
  ArrowUp,
  Bot,
  Brain,
  Check,
  ChevronDown,
  Code2,
  FileSearch,
  Cloud,
  Paperclip,
  Plus,
  ShieldCheck,
  Sparkles,
  Square,
  Users,
  Wand2,
  X,
  type LucideProps,
} from "lucide-react";
import {
  type Dispatch,
  type ForwardedRef,
  forwardRef,
  type ForwardRefExoticComponent,
  type RefAttributes,
  type RefObject,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

import { SegmentedControl } from "@/components/affectui/segmented-control";
import { Spinner } from "@/components/affectui/spinner";
import { AGENT_MODES, modeLabel } from "@/lib/agent-modes";
import type { Artifact, ModelsCatalog, Person, Skill, SpaceDetail, ThreadModelPref } from "@/lib/api";
import { onDraftSent, readDraft, removeSent, roomDraftKey, saveDraft, type Draft } from "@/lib/drafts";
import {
  loadRoomAudience,
  previewAudience,
  reviewApi,
  type ReviewRole,
  saveRoomAudience,
  type AudienceMode,
} from "@/lib/review";
import { useUserPreferences } from "@/lib/preferences";
import { useAnswerChecks, useFeature } from "@/lib/feature-flags";
import { cn, formatBytes } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { FileSourcePicker } from "../sources/FileSourcePicker";
import { useFileSources } from "../sources/useFileSources";
import { useRoomVerificationSetting } from "@/lib/verification";
import { NavigateContext } from "@/lib/navigate-context";
import { MemoryPreflightDrawer } from "./MemoryPreflightDrawer";
import { ModelPickerPopover } from "./ModelPickerPopover";
import type { FileSource } from "@/lib/file-sources";

function useIsCompactComposer(): boolean {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 740px)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 740px)");
    const sync = () => setCompact(mq.matches);
    sync();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", sync);
      return () => mq.removeEventListener("change", sync);
    }
    mq.addListener?.(sync);
    return () => mq.removeListener?.(sync);
  }, []);
  return compact;
}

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
  restoreDraft: (draft: {
    text?: string;
    files?: File[];
    artifacts?: Artifact[];
    to?: AudienceMode;
    role?: AgentRole;
    checkAnswer?: boolean;
  }) => void;
  dismissEscape: () => boolean;
};

type SuggestKind = "mention" | "skill" | "file";

type SuggestItem = {
  kind: SuggestKind;
  key: string;
  label: string;
  detail: string;
  insert: string;
  skill?: Skill;
  artifact?: Artifact;
};

const MODE_ICONS: Record<AgentRole, typeof Sparkles> = {
  lead: Sparkles,
  analyst: Code2,
  researcher: FileSearch,
  reviewer: ShieldCheck,
};

type SpaceComposerProps = {
  me: string;
  roomId: string;
  space?: SpaceDetail;
  skills: Skill[];
  files: Artifact[];
  activeTaskId?: string | null;
  sending: boolean;
  uploading: boolean;
  modelsCatalog?: ModelsCatalog;
  modelPref: ThreadModelPref;
  onModelPrefChange: (next: ThreadModelPref) => void;
  onTypingChange?: (typing: boolean) => void;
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
  onCancelActive?: () => void;
  onFilesBrought?: () => void;
  onRunSkill: (payload: {
    skill: Skill;
    values: Record<string, string>;
    extraNote: string;
    files: File[];
    existingArtifactIds: string[];
  }) => Promise<boolean>;
};

type UseSuggestionsOptions = {
  files: Artifact[];
  draftKey: string;
  setDraft: Dispatch<SetStateAction<string>>;
  setStagedFiles: Dispatch<SetStateAction<File[]>>;
  setStagedArtifacts: Dispatch<SetStateAction<Artifact[]>>;
  draftKeyRef: RefObject<string>;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  askAgentRef: RefObject<boolean>;
  setAttachmentNotice: Dispatch<SetStateAction<string>>;
  setHiddenFrom: Dispatch<SetStateAction<{ principal_id: string; display_name: string }[]>>;
  prevFilesIdsRef: RefObject<Set<string>>;
  setActiveSkill: Dispatch<SetStateAction<Skill | null>>;
  setSkillValues: Dispatch<SetStateAction<Record<string, string>>>;
  setSkillNote: Dispatch<SetStateAction<string>>;
};

function useSuggestions({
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
}: UseSuggestionsOptions) {
  const [suggest, setSuggest] = useState<{
    kind: SuggestKind;
    start: number;
    query: string;
  } | null>(null);
  useEffect(() => {
    if (draftKeyRef.current === draftKey) return;
    draftKeyRef.current = draftKey;
    const kept = readDraft(draftKey);
    setDraft(kept.text);
    setStagedFiles(kept.files);
    setStagedArtifacts(kept.artifacts);
    askAgentRef.current = false;
    setActiveSkill(null);
    setSkillValues({});
    setSkillNote("");
    setSuggest(null);
    setAttachmentNotice("");
    setHiddenFrom([]);
    prevFilesIdsRef.current = new Set();
    setCheckAnswer(false);
  }, [draftKey]);
  useEffect(
    () =>
      onDraftSent((key) => {
        if (key !== draftKeyRef.current) return;
        const left = readDraft(key);
        setDraft(left.text);
        setStagedFiles(left.files);
        setStagedArtifacts(left.artifacts);
      }),
    [],
  );
  useEffect(() => {
    const cur = new Set(files.map((f) => f.artifact_id));
    const prev = prevFilesIdsRef.current;
    if (prev.size > 0) {
      const removed = new Set([...prev].filter((id) => !cur.has(id)));
      if (removed.size > 0) {
        setStagedArtifacts((list) => list.filter((a) => !removed.has(a.artifact_id)));
      }
    }
    prevFilesIdsRef.current = cur;
  }, [files]);
  return { suggest, setSuggest };
}

type UseComposerInputOptions = {
  me: string;
  space: SpaceDetail | undefined;
  onTypingChange: ((typing: boolean) => void) | undefined;
  isCompact: boolean;
  isPersonal: boolean;
  memberCount: number;
  audience: AudienceMode;
  setAudience: Dispatch<SetStateAction<AudienceMode>>;
  chooseAudience: (next: AudienceMode) => void;
  draft: string;
  setStagedFiles: Dispatch<SetStateAction<File[]>>;
  setStagedArtifacts: Dispatch<SetStateAction<Artifact[]>>;
  askAgentRef: RefObject<boolean>;
};

function useComposerInput({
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
}: UseComposerInputOptions) {
  useEffect(() => {
    if (!space?.space_id) return;
    if (askAgentRef.current && space.kind !== "personal") {
      askAgentRef.current = false;
      setAudience("agent");
      saveRoomAudience(me, space.space_id, "agent");
      return;
    }
    setAudience(loadRoomAudience(me, space.space_id, space.kind, memberCount));
  }, [me, space?.space_id, space?.kind, memberCount]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (isPersonal) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        chooseAudience(audience === "people" ? "agent" : "people");
        textareaRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isPersonal, audience, chooseAudience]);
  const autoGrow = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const minH = isCompact ? 24 : 28;
    const maxH = isCompact ? 132 : 220;
    el.style.height = `${Math.min(maxH, Math.max(minH, el.scrollHeight))}px`;
  }, [isCompact]);
  useEffect(() => {
    autoGrow();
  }, [draft, autoGrow]);
  const typingTimerRef = useRef<number | undefined>(undefined);
  const typingOnRef = useRef(false);
  const signalTyping = useCallback(
    (active: boolean) => {
      if (!onTypingChange) return;
      if (active) {
        if (!typingOnRef.current) {
          typingOnRef.current = true;
          onTypingChange(true);
        }
        window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = window.setTimeout(() => {
          typingOnRef.current = false;
          onTypingChange(false);
        }, 3000);
      } else if (typingOnRef.current) {
        window.clearTimeout(typingTimerRef.current);
        typingOnRef.current = false;
        onTypingChange(false);
      }
    },
    [onTypingChange],
  );
  useEffect(() => {
    return () => {
      window.clearTimeout(typingTimerRef.current);
      if (typingOnRef.current) onTypingChange?.(false);
    };
  }, [onTypingChange]);
  const stageFiles = useCallback((list: FileList | File[]) => {
    const arr = Array.from(list);
    if (!arr.length) return;
    setStagedFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
      const next = [...prev];
      for (const f of arr) {
        const k = `${f.name}:${f.size}`;
        if (!seen.has(k)) {
          seen.add(k);
          next.push(f);
        }
      }
      return next;
    });
    textareaRef.current?.focus();
  }, []);
  const stageArtifactForSandbox = useCallback((artifact: Artifact) => {
    setStagedArtifacts((prev) =>
      prev.some((a) => a.artifact_id === artifact.artifact_id) ? prev : [...prev, artifact],
    );
    textareaRef.current?.focus();
  }, []);
  return { textareaRef, signalTyping, stageFiles, stageArtifactForSandbox };
}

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

function useSkillStart({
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

function useDraftRestore({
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

type UseSuggestionPickerOptions = {
  me: string;
  space: SpaceDetail | undefined;
  skills: Skill[];
  files: Artifact[];
  canSkills: boolean;
  audience: AudienceMode;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  hiddenFrom: { principal_id: string; display_name: string }[];
  suggest: { kind: SuggestKind; start: number; query: string } | null;
  setSuggest: Dispatch<SetStateAction<{ kind: SuggestKind; start: number; query: string } | null>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  stageArtifactForSandbox: (artifact: Artifact) => void;
  openSkillForm: (skill: Skill) => void;
};

function useSuggestionPicker({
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
}: UseSuggestionPickerOptions) {
  const [suggestIdx, setSuggestIdx] = useState(0);
  const detectSuggest = (value: string, cursor: number) => {
    const before = value.slice(0, cursor);
    const m = /(?:^|\s)([@/#])([a-zA-Z0-9._-]*)$/.exec(before);
    if (!m) {
      setSuggest(null);
      return;
    }
    const sigil = m[1]!;
    const query = (m[2] ?? "").toLowerCase();
    const start = cursor - query.length - 1;
    const kind: SuggestKind = sigil === "@" ? "mention" : sigil === "/" ? "skill" : "file";
    setSuggest({ kind, start, query });
    setSuggestIdx(0);
  };
  const hiddenIds = useMemo(() => new Set(hiddenFrom.map((p) => p.principal_id)), [hiddenFrom]);
  const suggestItems: SuggestItem[] = useMemo(() => {
    if (!suggest) return [];
    const q = suggest.query;
    if (suggest.kind === "mention") {
      const peopleItems: SuggestItem[] = (space?.people ?? [])
        .filter((p: Person) => p.principal_id !== me && !hiddenIds.has(p.principal_id))
        .map((p: Person) => ({
          kind: "mention" as const,
          key: `person:${p.principal_id}`,
          label: `@${p.principal_id}`,
          detail: p.display_name,
          insert: `@${p.principal_id} `,
        }));
      const roleItems: SuggestItem[] = [
        {
          kind: "mention" as const,
          key: "role:agent",
          label: "@agent",
          detail: "Ask the agent to answer",
          insert: "@agent ",
        },
      ];
      const ordered = audience === "people" ? [...peopleItems, ...roleItems] : [...roleItems, ...peopleItems];
      return ordered
        .filter((i) => !q || i.label.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q))
        .slice(0, 8);
    }
    if (suggest.kind === "skill") {
      if (!canSkills) return [];
      return skills
        .filter((s) => s.enabled)
        .filter((s) => !q || s.slug.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
        .slice(0, 8)
        .map((s) => ({
          kind: "skill" as const,
          key: `skill:${s.skill_id}`,
          label: `/${s.slug}`,
          detail: s.name + (s.parameters.length ? ` (${s.parameters.length} inputs)` : ""),
          insert: `/${s.slug} `,
          skill: s,
        }));
    }
    return files
      .filter((f) => !q || f.name.toLowerCase().includes(q) || (f.title || "").toLowerCase().includes(q))
      .slice(0, 8)
      .map((f) => ({
        kind: "file" as const,
        key: `file:${f.artifact_id}`,
        label: f.title || f.name,
        detail: `${f.kind}${f.version ? ` v${f.version}` : ""}`,
        insert: "",
        artifact: f,
      }));
  }, [suggest, space?.people, me, hiddenIds, skills, files, audience, canSkills]);
  const applySuggest = (item: SuggestItem) => {
    if (!suggest) return;
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? draft.length;
    const head = draft.slice(0, suggest.start);
    const tail = draft.slice(cursor);

    if (item.kind === "skill" && item.skill) {
      setSuggest(null);
      if (item.skill.parameters.length > 0) {
        openSkillForm(item.skill);
        setDraft((head + tail).trim());
        return;
      }
      const next = `${head}/${item.skill.slug} ${tail}`;
      setDraft(next);
      window.setTimeout(() => {
        el?.focus();
        const pos = head.length + item.skill!.slug.length + 2;
        el?.setSelectionRange(pos, pos);
      }, 0);
      return;
    }

    if (item.kind === "file" && item.artifact) {
      stageArtifactForSandbox(item.artifact);
      setDraft(`${head}${tail}`);
      setSuggest(null);
      window.setTimeout(() => el?.focus(), 0);
      return;
    }

    const next = `${head}${item.insert}${tail}`;
    setDraft(next);
    setSuggest(null);
    window.setTimeout(() => {
      el?.focus();
      const pos = head.length + item.insert.length;
      el?.setSelectionRange(pos, pos);
    }, 0);
  };
  return { suggestIdx, setSuggestIdx, detectSuggest, suggestItems, applySuggest };
}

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

function useLeadingSkill({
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

type UseComposerKeyDownOptions = {
  enterToSend: boolean;
  composerDraft: ReturnType<typeof useComposerDraft>;
  submitMessage: () => Promise<void>;
};

function useComposerKeyDown({ enterToSend, composerDraft, submitMessage }: UseComposerKeyDownOptions) {
  const { suggest, setSuggest, suggestionPicker } = composerDraft;

  const { suggestIdx, setSuggestIdx, suggestItems, applySuggest } = suggestionPicker;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggest && suggestItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSuggestIdx((i) => (i + 1) % suggestItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSuggestIdx((i) => (i - 1 + suggestItems.length) % suggestItems.length);
        return;
      }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        applySuggest(suggestItems[suggestIdx] ?? suggestItems[0]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSuggest(null);
        return;
      }
    }
    if (e.nativeEvent.isComposing) return;
    const shouldSend = enterToSend
      ? e.key === "Enter" && !e.shiftKey
      : e.key === "Enter" && (e.metaKey || e.ctrlKey);
    if (shouldSend) {
      e.preventDefault();
      void submitMessage();
    }
  };
  return handleKeyDown;
}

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

function useComposerPopovers({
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
  useEffect(() => {
    if (!willAskAgent) {
      setToolsOpen(false);
      setModeOpen(false);
    }
  }, [willAskAgent]);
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
    placeholder,
    openSlashSkills,
    audienceStatus,
  };
}

type SkillRunnerBarProps = {
  activeSkill: Skill;
  setActiveSkill: Dispatch<SetStateAction<Skill | null>>;
  skillValues: Record<string, string>;
  setSkillValues: Dispatch<SetStateAction<Record<string, string>>>;
  skillNote: string;
  setSkillNote: Dispatch<SetStateAction<string>>;
  skillFormRef: RefObject<HTMLFormElement | null>;
  runningSkill: boolean;
  submitActiveSkill: (e: React.FormEvent) => Promise<void>;
};

function SkillRunnerBar({
  activeSkill,
  setActiveSkill,
  skillValues,
  setSkillValues,
  skillNote,
  setSkillNote,
  skillFormRef,
  runningSkill,
  submitActiveSkill,
}: SkillRunnerBarProps) {
  return (
    <form ref={skillFormRef} className="skill-runner-bar" onSubmit={(e) => void submitActiveSkill(e)}>
      <div className="skill-runner-head">
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Wand2 size={14} className="text-blue-500" />
          <strong>/{activeSkill.slug}</strong>
          <span className="lbl">{activeSkill.name}</span>
        </div>
        <button type="button" className="link-btn" onClick={() => setActiveSkill(null)}>
          Cancel
        </button>
      </div>
      <div className="skill-runner-fields">
        {activeSkill.parameters.map((p) => (
          <label key={p.name} className="skill-runner-field">
            <span className="lbl">
              {p.label || p.name}
              {p.required ? " *" : ""}
            </span>
            {p.type === "select" && p.options?.length ? (
              <select
                value={skillValues[p.name] ?? ""}
                required={p.required}
                onChange={(e) => setSkillValues((v) => ({ ...v, [p.name]: e.target.value }))}
              >
                <option value="">Choose…</option>
                {p.options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={p.type === "number" ? "number" : "text"}
                required={p.required}
                placeholder={p.placeholder ?? ""}
                value={skillValues[p.name] ?? ""}
                onChange={(e) => setSkillValues((v) => ({ ...v, [p.name]: e.target.value }))}
              />
            )}
          </label>
        ))}
        <label className="skill-runner-field">
          <span className="lbl">Extra instruction (optional)</span>
          <input
            value={skillNote}
            onChange={(e) => setSkillNote(e.target.value)}
            placeholder="Anything else it should know…"
          />
        </label>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button type="submit" size="sm" variant="accent" disabled={runningSkill}>
          <Sparkles size={13} />
          {runningSkill ? "Starting…" : `Use /${activeSkill.slug}`}
        </Button>
      </div>
    </form>
  );
}

type SuggestionListProps = {
  suggestionPicker: ReturnType<typeof useSuggestionPicker>;
};

function SuggestionList({ suggestionPicker }: SuggestionListProps) {
  const { suggestIdx, suggestItems, applySuggest } = suggestionPicker;

  return (
    <div className="suggest-pop" role="listbox" aria-label="Suggestions">
      {suggestItems.map((item, idx) => (
        <button
          key={item.key}
          type="button"
          role="option"
          aria-selected={idx === suggestIdx}
          className={cn("suggest-item", idx === suggestIdx && "is-active")}
          onMouseDown={(e) => {
            e.preventDefault();
            applySuggest(item);
          }}
        >
          <span className="suggest-lbl">{item.label}</span>
          <span className="suggest-det">{item.detail}</span>
        </button>
      ))}
    </div>
  );
}

type AudienceBarProps = {
  chooseAudience: (next: AudienceMode) => void;
  willAskAgent: boolean;
  audienceStatus: string;
};

function AudienceBar({ chooseAudience, willAskAgent, audienceStatus }: AudienceBarProps) {
  return (
    <div className="audience-bar" data-testid="composer-audience-bar">
      <SegmentedControl<AudienceMode>
        size="sm"
        variant="tray"
        aria-label="Choose who receives this message"
        value={willAskAgent ? "agent" : "people"}
        onChange={(next) => chooseAudience(next)}
        options={[
          { value: "people", label: "Message people", icon: <Users size={12} /> },
          { value: "agent", label: "Ask the agent", icon: <Bot size={12} /> },
        ]}
      />
      <span
        className="audience-hint"
        data-testid="composer-audience-hint"
        title="Switch with ⇧⌘M or Ctrl+Shift+M"
      >
        {audienceStatus}
      </span>
    </div>
  );
}

type StagedFilesStripProps = {
  stagedFiles: File[];
  setStagedFiles: Dispatch<SetStateAction<File[]>>;
  stagedArtifacts: Artifact[];
  setStagedArtifacts: Dispatch<SetStateAction<Artifact[]>>;
};

function StagedFilesStrip({
  stagedFiles,
  setStagedFiles,
  stagedArtifacts,
  setStagedArtifacts,
}: StagedFilesStripProps) {
  return (
    <div className="staged-strip chips">
      {stagedFiles.map((f, idx) => (
        <span key={`${f.name}-${idx}`} className="staged-pill">
          <Paperclip size={11} />
          <span className="truncate" style={{ maxWidth: 180 }}>
            {f.name}
          </span>
          <span className="lbl">{formatBytes(f.size)}</span>
          <button
            type="button"
            aria-label="Remove staged file"
            title={`Remove ${f.name}`}
            onClick={() => setStagedFiles((prev) => prev.filter((_, i) => i !== idx))}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      {stagedArtifacts.map((a) => (
        <span key={a.artifact_id} className="staged-pill is-artifact">
          <Code2 size={11} />
          <span className="truncate" style={{ maxWidth: 180 }}>
            {a.title || a.name}
          </span>
          <span className="lbl">file</span>
          <button
            type="button"
            aria-label={`Detach ${a.name}`}
            onClick={() => setStagedArtifacts((prev) => prev.filter((x) => x.artifact_id !== a.artifact_id))}
          >
            <X size={11} />
          </button>
        </span>
      ))}
    </div>
  );
}

type AskAgentToggleProps = {
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  signalTyping: (active: boolean) => void;
  detectSuggest: (value: string, cursor: number) => void;
  willAskAgent: boolean;
  handleKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  placeholder: string;
};

function AskAgentToggle({
  draft,
  setDraft,
  textareaRef,
  signalTyping,
  detectSuggest,
  willAskAgent,
  handleKeyDown,
  placeholder,
}: AskAgentToggleProps) {
  return (
    <textarea
      id="msg"
      ref={textareaRef}
      rows={1}
      value={draft}
      placeholder={placeholder}
      aria-label={willAskAgent ? "Ask the agent" : "Message teammates"}
      onChange={(e) => {
        const val = e.target.value;
        setDraft(val);
        detectSuggest(val, e.target.selectionStart ?? val.length);
        signalTyping(val.trim().length > 0);
      }}
      onClick={(e) =>
        detectSuggest(e.currentTarget.value, e.currentTarget.selectionStart ?? e.currentTarget.value.length)
      }
      onKeyDown={handleKeyDown}
    />
  );
}

type ComposerFilePickerProps = {
  space: SpaceDetail;
  onFilesBrought: (() => void) | undefined;
  sources: FileSource[];
  reloadSources: () => Promise<void>;
  stageArtifactForSandbox: (artifact: Artifact) => void;
  setPicking: Dispatch<SetStateAction<boolean>>;
};

function ComposerFilePicker({
  space,
  onFilesBrought,
  sources,
  reloadSources,
  stageArtifactForSandbox,
  setPicking,
}: ComposerFilePickerProps) {
  return (
    <FileSourcePicker
      spaceId={space.space_id}
      sources={sources}
      onSourcesChanged={reloadSources}
      onClose={() => setPicking(false)}
      onBrought={(brought) => {
        for (const f of brought)
          stageArtifactForSandbox({
            artifact_id: f.artifact_id,
            name: f.name,
            kind: "",
            size_bytes: null,
            created_at: "",
            task_id: null,
          });
        onFilesBrought?.();
      }}
    />
  );
}

type AttachMenuTriggerProps = {
  autoVerifyOn: boolean;
  checkAnswer: boolean;
  toolsOpen: boolean;
  willAskAgent: boolean;
  openedByTouchRef: RefObject<boolean>;
};

function AttachMenuTrigger({
  autoVerifyOn,
  checkAnswer,
  toolsOpen,
  willAskAgent,
  openedByTouchRef,
}: AttachMenuTriggerProps) {
  return (
    <Popover.Trigger asChild>
      <button
        type="button"
        className={cn(
          "compact-plus-btn attach-btn",
          toolsOpen && "is-open",
          willAskAgent && checkAnswer && !autoVerifyOn && "has-active",
        )}
        aria-label="Attachments and options"
        title="Attachments and options"
        onPointerDown={(e) => {
          openedByTouchRef.current = e.pointerType === "touch";
        }}
        onKeyDown={() => {
          openedByTouchRef.current = false;
        }}
      >
        <Plus size={16} />
      </button>
    </Popover.Trigger>
  );
}

type AttachFromComputerItemProps = {
  sources: FileSource[];
  setToolsOpen: Dispatch<SetStateAction<boolean>>;
  skipFocusRestoreRef: RefObject<boolean>;
  setPicking: Dispatch<SetStateAction<boolean>>;
};

function AttachFromComputerItem({
  sources,
  setToolsOpen,
  skipFocusRestoreRef,
  setPicking,
}: AttachFromComputerItemProps) {
  return (
    <button
      type="button"
      className="composer-sheet-item"
      onClick={() => {
        skipFocusRestoreRef.current = true;
        setToolsOpen(false);
        setPicking(true);
      }}
    >
      <Cloud size={15} />
      <span className="composer-sheet-lbl">
        {sources.length === 1 ? `From ${sources[0]!.name}` : "From other places"}
      </span>
    </button>
  );
}

type VerifyToggleItemProps = {
  sending: boolean;
  uploading: boolean;
  autoVerifyOn: boolean;
  checkAnswer: boolean;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
};

function VerifyToggleItem({
  sending,
  uploading,
  autoVerifyOn,
  checkAnswer,
  setCheckAnswer,
}: VerifyToggleItemProps) {
  return (
    <>
      <div className="composer-sheet-sep" />
      {autoVerifyOn ? (
        <div className="composer-sheet-item is-static">
          <ShieldCheck size={15} />
          <span className="composer-sheet-lbl">Auto-checked</span>
          <span className="composer-sheet-pill is-muted">Room</span>
        </div>
      ) : (
        <button
          type="button"
          className={cn("composer-sheet-item", checkAnswer && "is-on")}
          aria-pressed={checkAnswer}
          disabled={sending || uploading}
          onClick={() => setCheckAnswer((v) => !v)}
        >
          <ShieldCheck size={15} />
          <span className="composer-sheet-lbl">Check this answer</span>
          <span className={cn("composer-sheet-pill", checkAnswer && "is-on")}>
            {checkAnswer ? "On" : "Off"}
          </span>
        </button>
      )}
    </>
  );
}

type RoleMenuProps = {
  canSandboxPython: boolean;
  isCompact: boolean;
  composerDraft: ReturnType<typeof useComposerDraft>;
  effectiveRole: AgentRole;
  activeMode: string;
  ActiveModeIcon: ForwardRefExoticComponent<Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>>;
  composerPopovers: ReturnType<typeof useComposerPopovers>;
};

function RoleMenu({
  canSandboxPython,
  isCompact,
  composerDraft,
  effectiveRole,
  activeMode,
  ActiveModeIcon,
  composerPopovers,
}: RoleMenuProps) {
  const { setRole, modeOpen, setModeOpen } = composerDraft;

  const {
    openedByTouchRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
  } = composerPopovers;

  return (
    <Popover.Root open={modeOpen} onOpenChange={handlePopoverOpenChange(setModeOpen)}>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn("compact-mode-trigger", (!isCompact || effectiveRole !== "lead") && "is-active")}
          aria-label={`Agent mode: ${activeMode}`}
          title={`Agent mode: ${activeMode}`}
          onPointerDown={(e) => {
            openedByTouchRef.current = e.pointerType === "touch";
          }}
          onKeyDown={() => {
            openedByTouchRef.current = false;
          }}
        >
          <ActiveModeIcon size={13} className="shrink-0" />
          <span>{activeMode}</span>
          <ChevronDown size={11} className="opacity-65 shrink-0" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={10}
          aria-label="Choose agent mode"
          className="composer-sheet-pop mode-sheet-pop"
          data-testid="composer-mobile-modes"
          onOpenAutoFocus={handlePopoverOpenAutoFocus}
          onCloseAutoFocus={handlePopoverCloseAutoFocus}
        >
          <div className="composer-sheet-head">Agent mode</div>
          {AGENT_MODES.filter((m) => m.id !== "analyst" || canSandboxPython).map((m) => {
            const Icon = MODE_ICONS[m.id];
            const selected = effectiveRole === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={cn("composer-sheet-item is-mode", selected && "is-on")}
                aria-pressed={selected}
                onClick={() => {
                  setRole(m.id);
                  setModeOpen(false);
                }}
              >
                <Icon size={15} className="shrink-0" />
                <span className="composer-sheet-col">
                  <span className="composer-sheet-lbl">{m.label}</span>
                  <span className="composer-sheet-hint">{m.hint}</span>
                </span>
                {selected && <Check size={14} className="shrink-0" />}
              </button>
            );
          })}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

type ComposerSubmitGroupProps = {
  space: SpaceDetail | undefined;
  activeTaskId: string | null | undefined;
  sending: boolean;
  uploading: boolean;
  onCancelActive: (() => void) | undefined;
  isCompact: boolean;
  willAskAgent: boolean;
  steering: boolean;
  steerMode: "steer" | "follow_up";
  setSteerMode: Dispatch<SetStateAction<"steer" | "follow_up">>;
  hasInput: boolean;
};

function ComposerSubmitGroup({
  space,
  activeTaskId,
  sending,
  uploading,
  onCancelActive,
  isCompact,
  willAskAgent,
  steering,
  steerMode,
  setSteerMode,
  hasInput,
}: ComposerSubmitGroupProps) {
  return (
    <div className="composer-submit-group">
      {activeTaskId && willAskAgent && (!isCompact || hasInput) && (
        <SegmentedControl<"steer" | "follow_up">
          className="steer-mode-switch"
          size="sm"
          variant="tray"
          aria-label="Delivery mode"
          value={steerMode}
          onChange={(next) => setSteerMode(next)}
          options={[
            { value: "steer", label: "Steer" },
            { value: "follow_up", label: "Queue" },
          ]}
        />
      )}
      {activeTaskId && !hasInput && onCancelActive ? (
        <button
          type="button"
          className="send-btn is-icon is-stop"
          aria-label="Stop running agent"
          title="Stop running agent"
          onClick={onCancelActive}
        >
          <Square size={12} />
        </button>
      ) : (
        <>
          {activeTaskId && onCancelActive && (
            <button
              type="button"
              className="icon-tool-btn compact-stop-btn"
              aria-label="Stop running agent"
              title="Stop running agent"
              onClick={onCancelActive}
            >
              <Square size={11} />
            </button>
          )}
          <button
            type="submit"
            className="send-btn is-icon"
            disabled={!hasInput || !space || sending || uploading || steering}
            title={
              !willAskAgent
                ? "Send message to teammates"
                : activeTaskId
                  ? steerMode === "follow_up"
                    ? "Queue follow-up for running agent"
                    : "Steer live agent"
                  : "Ask the agent"
            }
            aria-label={
              !willAskAgent
                ? "Send to people"
                : activeTaskId
                  ? steerMode === "follow_up"
                    ? "Queue follow-up"
                    : "Steer agent"
                  : "Ask agent"
            }
          >
            {sending || uploading || steering ? (
              <Spinner size={13} className="text-current" />
            ) : (
              <>
                <span className="sr-only">
                  {!willAskAgent
                    ? "Send"
                    : activeTaskId
                      ? steerMode === "follow_up"
                        ? "Queue"
                        : "Steer"
                      : "Ask agent"}
                </span>
                <ArrowUp size={16} />
              </>
            )}
          </button>
        </>
      )}
    </div>
  );
}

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

function useMessageSubmit({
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

type AttachMenuProps = {
  activeTaskId: string | null | undefined;
  sending: boolean;
  uploading: boolean;
  canExternalSources: boolean;
  canVerification: boolean;
  autoVerifyOn: boolean;
  sources: FileSource[];
  checkAnswer: boolean;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  toolsOpen: boolean;
  setToolsOpen: Dispatch<SetStateAction<boolean>>;
  willAskAgent: boolean;
  hasEnabledSkills: boolean;
  composerPopovers: ReturnType<typeof useComposerPopovers>;
  setPicking: Dispatch<SetStateAction<boolean>>;
  fileInputRef: RefObject<HTMLInputElement | null>;
};

function AttachMenu({
  activeTaskId,
  sending,
  uploading,
  canExternalSources,
  canVerification,
  autoVerifyOn,
  sources,
  checkAnswer,
  setCheckAnswer,
  toolsOpen,
  setToolsOpen,
  willAskAgent,
  hasEnabledSkills,
  composerPopovers,
  setPicking,
  fileInputRef,
}: AttachMenuProps) {
  const {
    openedByTouchRef,
    skipFocusRestoreRef,
    handlePopoverOpenChange,
    handlePopoverOpenAutoFocus,
    handlePopoverCloseAutoFocus,
    openSlashSkills,
  } = composerPopovers;

  return (
    <Popover.Root open={toolsOpen} onOpenChange={handlePopoverOpenChange(setToolsOpen)}>
      <AttachMenuTrigger
        autoVerifyOn={autoVerifyOn}
        checkAnswer={checkAnswer}
        toolsOpen={toolsOpen}
        willAskAgent={willAskAgent}
        openedByTouchRef={openedByTouchRef}
      />
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={10}
          aria-label="Composer tools"
          className="composer-sheet-pop"
          data-testid="composer-mobile-tools"
          onOpenAutoFocus={handlePopoverOpenAutoFocus}
          onCloseAutoFocus={handlePopoverCloseAutoFocus}
        >
          <button
            type="button"
            className="composer-sheet-item"
            onClick={() => {
              skipFocusRestoreRef.current = true;
              setToolsOpen(false);
              fileInputRef.current?.click();
            }}
          >
            <Paperclip size={15} />
            <span className="composer-sheet-lbl">Attach file</span>
          </button>
          {canExternalSources && sources.length > 0 && (
            <AttachFromComputerItem
              sources={sources}
              setToolsOpen={setToolsOpen}
              skipFocusRestoreRef={skipFocusRestoreRef}
              setPicking={setPicking}
            />
          )}
          {willAskAgent && hasEnabledSkills && (
            <button
              type="button"
              className="composer-sheet-item"
              onClick={() => {
                skipFocusRestoreRef.current = true;
                setToolsOpen(false);
                openSlashSkills();
              }}
            >
              <Wand2 size={15} />
              <span className="composer-sheet-lbl">Browse skills</span>
              <span className="composer-sheet-meta">/</span>
            </button>
          )}
          {willAskAgent && canVerification && !activeTaskId && (
            <VerifyToggleItem
              sending={sending}
              uploading={uploading}
              autoVerifyOn={autoVerifyOn}
              checkAnswer={checkAnswer}
              setCheckAnswer={setCheckAnswer}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

type ComposerRightControlsProps = {
  space: SpaceDetail | undefined;
  activeTaskId: string | null | undefined;
  sending: boolean;
  uploading: boolean;
  onCancelActive: (() => void) | undefined;
  canVerification: boolean;
  isCompact: boolean;
  autoVerifyOn: boolean;
  checkAnswer: boolean;
  setCheckAnswer: Dispatch<SetStateAction<boolean>>;
  willAskAgent: boolean;
  steerMode: "steer" | "follow_up";
  setSteerMode: Dispatch<SetStateAction<"steer" | "follow_up">>;
  steering: boolean;
  hasInput: boolean;
};

function ComposerRightControls({
  space,
  activeTaskId,
  sending,
  uploading,
  onCancelActive,
  canVerification,
  isCompact,
  autoVerifyOn,
  checkAnswer,
  setCheckAnswer,
  willAskAgent,
  steerMode,
  setSteerMode,
  steering,
  hasInput,
}: ComposerRightControlsProps) {
  return (
    <div className="composer-compact-right">
      {willAskAgent && canVerification && !activeTaskId && checkAnswer && !autoVerifyOn && (
        <button
          type="button"
          className="compact-verify-pill"
          title="Checking this answer — click to turn off"
          aria-label="Check this answer enabled"
          onClick={() => setCheckAnswer(false)}
        >
          <ShieldCheck size={13} />
        </button>
      )}

      <ComposerSubmitGroup
        space={space}
        activeTaskId={activeTaskId}
        sending={sending}
        uploading={uploading}
        onCancelActive={onCancelActive}
        isCompact={isCompact}
        willAskAgent={willAskAgent}
        steering={steering}
        steerMode={steerMode}
        setSteerMode={setSteerMode}
        hasInput={hasInput}
      />
    </div>
  );
}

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

function useComposerDraft({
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
}: UseComposerDraftOptions): {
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
  const { suggest, setSuggest } = useSuggestions({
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
  const { textareaRef, signalTyping, stageFiles, stageArtifactForSandbox } = useComposerInput({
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
  const [role, setRole] = useState<AgentRole>("lead");
  const { setPromptAndFocus, openSkillForm, skillFormRef, startSkill } = useSkillStart({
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
  const { restoreDraft, toolsOpen, setToolsOpen, modeOpen, setModeOpen, dismissEscape } = useDraftRestore({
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

function useComposerSubmit({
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

export const SpaceComposer = forwardRef<SpaceComposerHandle, SpaceComposerProps>(function SpaceComposer(
  {
    me,
    roomId,
    space,
    skills,
    files,
    activeTaskId,
    sending,
    uploading,
    modelsCatalog,
    modelPref,
    onModelPrefChange,
    onTypingChange,
    onSend,
    onSteer,
    onCancelActive,
    onFilesBrought,
    onRunSkill,
  },
  ref,
) {
  const { preferences: userPrefs } = useUserPreferences();
  const enterToSend = userPrefs.enter_to_send;
  const canExternalSources = useFeature("external_file_sources");
  const canSandboxPython = useFeature("sandbox_python");
  const canSkills = useFeature("skills");
  const canMemory = useFeature("memory");
  const canVerification = useAnswerChecks();
  const canModelPicker = useFeature("model_picker");
  const isCompact = useIsCompactComposer();
  const { setting: verifySetting } = useRoomVerificationSetting(
    canVerification ? space?.space_id : undefined,
  );
  const autoVerifyOn = verifySetting?.effective === "on" || verifySetting?.effective === "required";
  const isPersonal = space?.kind === "personal";
  const memberCount = space?.people?.length ?? space?.members?.length ?? 1;
  const draftKey = roomDraftKey(me, roomId);
  const navigate = useContext(NavigateContext);
  const { sources, reload: reloadSources } = useFileSources();
  const [audience, setAudience] = useState<AudienceMode>(() =>
    loadRoomAudience(me, space?.space_id ?? "", space?.kind, memberCount),
  );
  const chooseAudience = useCallback(
    (next: AudienceMode) => {
      if (isPersonal) return;
      setAudience(next);
      if (space?.space_id) saveRoomAudience(me, space.space_id, next);
    },
    [isPersonal, me, space?.space_id],
  );
  const draftKeyRef = useRef(draftKey);
  const [draft, setDraft] = useState(() => readDraft(draftKey).text);
  const [stagedFiles, setStagedFiles] = useState<File[]>(() => readDraft(draftKey).files);
  const [stagedArtifacts, setStagedArtifacts] = useState<Artifact[]>(() => readDraft(draftKey).artifacts);
  useEffect(() => {
    saveDraft(draftKeyRef.current, { text: draft, files: stagedFiles, artifacts: stagedArtifacts });
  }, [draft, stagedFiles, stagedArtifacts]);
  const [skillNote, setSkillNote] = useState("");
  const [checkAnswer, setCheckAnswer] = useState(false);
  const askAgentRef = useRef(false);
  const [attachmentNotice, setAttachmentNotice] = useState("");
  const [hiddenFrom, setHiddenFrom] = useState<{ principal_id: string; display_name: string }[]>([]);
  const prevFilesIdsRef = useRef<Set<string>>(new Set());
  const [activeSkill, setActiveSkill] = useState<Skill | null>(null);
  const [skillValues, setSkillValues] = useState<Record<string, string>>({});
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
  const {
    suggest,
    setSuggest,
    textareaRef,
    signalTyping,
    stageFiles,
    stageArtifactForSandbox,
    role,
    skillFormRef,
    toolsOpen,
    setToolsOpen,
    setModeOpen,
    suggestionPicker,
  } = composerDraft;
  const { setSuggestIdx, detectSuggest, suggestItems } = suggestionPicker;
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
  const { steering, submitMessage, runningSkill, submitActiveSkill } = useComposerSubmit({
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
  const { placeholder, audienceStatus } = composerPopovers;
  const [picking, setPicking] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [memoryPreflightOpen, setMemoryPreflightOpen] = useState(false);
  return (
    <div className="composer-wrap" data-testid="conclave-composer">
      {activeSkill && (
        <SkillRunnerBar
          activeSkill={activeSkill}
          setActiveSkill={setActiveSkill}
          skillValues={skillValues}
          setSkillValues={setSkillValues}
          skillNote={skillNote}
          setSkillNote={setSkillNote}
          skillFormRef={skillFormRef}
          runningSkill={runningSkill}
          submitActiveSkill={submitActiveSkill}
        />
      )}

      {suggest && suggestItems.length > 0 && <SuggestionList suggestionPicker={suggestionPicker} />}

      <form
        className={cn(
          "composer is-pill",
          isCompact && "is-compact",
          !isPersonal && "is-shared",
          !willAskAgent && "is-people-mode",
          activeTaskId && willAskAgent && "is-run-live",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          void submitMessage();
        }}
      >
        {!isPersonal && space && (
          <AudienceBar
            chooseAudience={chooseAudience}
            willAskAgent={willAskAgent}
            audienceStatus={audienceStatus}
          />
        )}

        {(stagedFiles.length > 0 || stagedArtifacts.length > 0) && (
          <StagedFilesStrip
            stagedFiles={stagedFiles}
            setStagedFiles={setStagedFiles}
            stagedArtifacts={stagedArtifacts}
            setStagedArtifacts={setStagedArtifacts}
          />
        )}

        {attachmentNotice && (
          <div className="composer-attachment-notice" role="status" data-testid="composer-attachment-notice">
            <AlertTriangle size={13} className="shrink-0" />
            <span>{attachmentNotice}</span>
          </div>
        )}

        <AskAgentToggle
          draft={draft}
          setDraft={setDraft}
          textareaRef={textareaRef}
          signalTyping={signalTyping}
          detectSuggest={detectSuggest}
          willAskAgent={willAskAgent}
          handleKeyDown={handleKeyDown}
          placeholder={placeholder}
        />

        <div className={cn("composer-foot is-pill", isCompact && "is-compact")}>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files?.length) stageFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {canExternalSources && picking && space && (
            <ComposerFilePicker
              space={space}
              onFilesBrought={onFilesBrought}
              sources={sources}
              reloadSources={reloadSources}
              stageArtifactForSandbox={stageArtifactForSandbox}
              setPicking={setPicking}
            />
          )}

          <div className="composer-compact-left">
            {hasCompactMenuExtras ? (
              <AttachMenu
                activeTaskId={activeTaskId}
                sending={sending}
                uploading={uploading}
                canExternalSources={canExternalSources}
                canVerification={canVerification}
                autoVerifyOn={autoVerifyOn}
                sources={sources}
                checkAnswer={checkAnswer}
                setCheckAnswer={setCheckAnswer}
                toolsOpen={toolsOpen}
                setToolsOpen={setToolsOpen}
                willAskAgent={willAskAgent}
                hasEnabledSkills={hasEnabledSkills}
                composerPopovers={composerPopovers}
                setPicking={setPicking}
                fileInputRef={fileInputRef}
              />
            ) : (
              <button
                type="button"
                className="compact-plus-btn attach-btn"
                aria-label="Attach file"
                title="Attach file"
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus size={16} />
              </button>
            )}

            {willAskAgent && !(isCompact && activeTaskId && hasInput) && (
              <RoleMenu
                canSandboxPython={canSandboxPython}
                isCompact={isCompact}
                composerDraft={composerDraft}
                effectiveRole={effectiveRole}
                activeMode={activeMode}
                ActiveModeIcon={ActiveModeIcon}
                composerPopovers={composerPopovers}
              />
            )}

            {willAskAgent && canModelPicker && !(isCompact && activeTaskId && hasInput) && (
              <ModelPickerPopover
                catalog={modelsCatalog}
                pref={modelPref}
                onChange={onModelPrefChange}
                compact
                returnFocusTo={textareaRef}
              />
            )}

            {willAskAgent && canMemory && space && !(isCompact && activeTaskId && hasInput) && (
              <button
                type="button"
                className="compact-mode-trigger"
                aria-label="Inspect eligible memories for this task"
                title="Inspect what memories this task could source (dry-run)"
                data-testid="composer-memory-preflight"
                onClick={() => setMemoryPreflightOpen(true)}
              >
                <Brain size={13} className="shrink-0" />
                {!isCompact && <span>Memories</span>}
              </button>
            )}
          </div>

          <ComposerRightControls
            space={space}
            activeTaskId={activeTaskId}
            sending={sending}
            uploading={uploading}
            onCancelActive={onCancelActive}
            canVerification={canVerification}
            isCompact={isCompact}
            autoVerifyOn={autoVerifyOn}
            checkAnswer={checkAnswer}
            setCheckAnswer={setCheckAnswer}
            willAskAgent={willAskAgent}
            steerMode={steerMode}
            setSteerMode={setSteerMode}
            steering={steering}
            hasInput={hasInput}
          />
        </div>
      </form>
      {canMemory && memoryPreflightOpen && space && (
        <MemoryPreflightDrawer
          spaceId={space.space_id}
          prompt={draft}
          onClose={() => setMemoryPreflightOpen(false)}
          onManageMemories={(memoryId) => {
            setMemoryPreflightOpen(false);
            navigate?.({ view: "memories", ...(memoryId ? { memoryId } : {}) });
          }}
        />
      )}
    </div>
  );
});
