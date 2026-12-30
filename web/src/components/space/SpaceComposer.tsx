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
} from "lucide-react";
import {
  forwardRef,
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
import type {
  Artifact,
  ModelsCatalog,
  Person,
  Skill,
  SpaceDetail,
  ThreadModelPref,
} from "@/lib/api";
import { onDraftSent, readDraft, removeSent, roomDraftKey, saveDraft, type Draft } from "@/lib/drafts";
import {
  loadRoomAudience,
  previewAudience,
  reviewApi,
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
  /** Put a skill in the box, ahead of what is typed there, or open its questions if it has any. */
  startSkill: (skill: Skill) => void;
  /** Restore a failed message back into the composer preserving audience, role, files, artifacts, and existing text. */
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
  /** The room on screen. Known before `space`, which arrives when the room has loaded. */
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
  /** "ended" when that run is over: the text then goes out as a new question. */
  onSteer: (
    text: string,
    mode: "steer" | "follow_up",
    fallback: SteerFallbackPayload,
  ) => Promise<boolean | "ended">;
  onCancelActive?: () => void;
  /** Files were copied into the room from somewhere else. */
  onFilesBrought?: () => void;
  onRunSkill: (payload: {
    skill: Skill;
    values: Record<string, string>;
    extraNote: string;
    files: File[];
    existingArtifactIds: string[];
  }) => Promise<boolean>;
};

export const SpaceComposer = forwardRef<SpaceComposerHandle, SpaceComposerProps>(
  function SpaceComposer(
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
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const typingTimerRef = useRef<number | undefined>(undefined);
    const typingOnRef = useRef(false);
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
    const autoVerifyOn =
      verifySetting?.effective === "on" || verifySetting?.effective === "required";

    const isPersonal = space?.kind === "personal";
    const memberCount = space?.people?.length ?? space?.members?.length ?? 1;

    const draftKey = roomDraftKey(me, roomId);
    const [draft, setDraft] = useState(() => readDraft(draftKey).text);
    const [audience, setAudience] = useState<AudienceMode>(() =>
      loadRoomAudience(me, space?.space_id ?? "", space?.kind, memberCount),
    );
    const [role, setRole] = useState<AgentRole>("lead");
    const [checkAnswer, setCheckAnswer] = useState(false);
    const [toolsOpen, setToolsOpen] = useState(false);
    const [modeOpen, setModeOpen] = useState(false);
    const [memoryPreflightOpen, setMemoryPreflightOpen] = useState(false);
    const navigate = useContext(NavigateContext);
    const hadTextareaFocusRef = useRef(false);
    const openedByTouchRef = useRef(false);
    const skipFocusRestoreRef = useRef(false);
    const [stagedFiles, setStagedFiles] = useState<File[]>(() => readDraft(draftKey).files);
    const [stagedArtifacts, setStagedArtifacts] = useState<Artifact[]>(() => readDraft(draftKey).artifacts);
    /** The room that what is in the box belongs to. */
    const draftKeyRef = useRef(draftKey);
    /** A question handed over from search while the room was still loading. */
    const askAgentRef = useRef(false);
    const { sources, reload: reloadSources } = useFileSources();
    const [picking, setPicking] = useState(false);
    const [attachmentNotice, setAttachmentNotice] = useState("");
    const [hiddenFrom, setHiddenFrom] = useState<{ principal_id: string; display_name: string }[]>([]);
    const prevFilesIdsRef = useRef<Set<string>>(new Set());

    // Slash skill parameter form
    const [activeSkill, setActiveSkill] = useState<Skill | null>(null);
    const [skillValues, setSkillValues] = useState<Record<string, string>>({});
    const [skillNote, setSkillNote] = useState("");
    const [runningSkill, setRunningSkill] = useState(false);
    const skillFormRef = useRef<HTMLFormElement>(null);
    const [steering, setSteering] = useState(false);
    const [steerMode, setSteerMode] = useState<"steer" | "follow_up">("steer");

    // Autocomplete menu
    const [suggest, setSuggest] = useState<{
      kind: SuggestKind;
      start: number;
      query: string;
    } | null>(null);
    const [suggestIdx, setSuggestIdx] = useState(0);

    const chooseAudience = useCallback(
      (next: AudienceMode) => {
        if (isPersonal) return;
        setAudience(next);
        if (space?.space_id) saveRoomAudience(me, space.space_id, next);
      },
      [isPersonal, me, space?.space_id],
    );

    // Keep what is typed per room. Runs before the switch below, so it is still saved under the room it was typed in.
    useEffect(() => {
      saveDraft(draftKeyRef.current, { text: draft, files: stagedFiles, artifacts: stagedArtifacts });
    }, [draft, stagedFiles, stagedArtifacts]);

    // Only a change of room (or person) changes the box. The room finishing to load does not.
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

    // If a staged room file is removed from the room's files list, detach it automatically.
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

    // Load remembered or default audience whenever room or member count resolves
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

    // Global keyboard shortcut (⌘⇧M / Ctrl+Shift+M) to toggle Message people <-> Ask the agent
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

    const hiddenIds = useMemo(
      () => new Set(hiddenFrom.map((p) => p.principal_id)),
      [hiddenFrom],
    );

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

    const effectiveAudience = useMemo(
      () => previewAudience(draft, isPersonal ? "agent" : audience, role, space?.kind, space?.people ?? []),
      [draft, isPersonal, audience, role, space?.kind, space?.people],
    );

    const willAskAgent = effectiveAudience.to === "agent";
    const rawRole: AgentRole = effectiveAudience.role ?? role;
    const effectiveRole: AgentRole = rawRole === "analyst" && !canSandboxPython ? "lead" : rawRole;
    const stagedArtifactIdsKey = useMemo(
      () => stagedArtifacts.map((a) => a.artifact_id).join(","),
      [stagedArtifacts],
    );
    const peopleKey = useMemo(
      () => (space?.people ?? []).map((p) => `${p.principal_id}:${p.display_name}`).join(","),
      [space?.people],
    );
    const filesKey = useMemo(
      () => files.map((f) => f.artifact_id).join(","),
      [files],
    );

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
      const matched = skills.find(
        (s) => s.enabled && s.slug.toLowerCase() === slugMatch[1]!.toLowerCase(),
      );
      if (!matched) return undefined;
      return { skill: matched, extraNote: slugMatch[2]?.trim() ?? "" };
    };

    const submitMessage = async () => {
      const trimmed = draft.trim();
      if (!trimmed && stagedFiles.length === 0) return;
      if (!space || sending || uploading || steering) return;
      const key = draftKeyRef.current;
      const sent: Draft = { text: draft, files: stagedFiles, artifacts: stagedArtifacts };
      const selectedTo: AudienceMode = isPersonal ? "agent" : audience;
      const skillMatch = matchLeadingSkill(trimmed);

      // Unified steering: when an agent run is in flight and user is talking to the agent, steer or queue follow-up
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

      // Check for leading /slug skill match (disabled when automations.skills is turned off)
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

    const activeMode = modeLabel(effectiveRole);
    const ActiveModeIcon = MODE_ICONS[effectiveRole];
    const hasEnabledSkills = canSkills && skills.some((s) => s.enabled);
    const hasInput = Boolean(draft.trim() || stagedFiles.length > 0);
    const hasCompactMenuExtras =
      (canExternalSources && sources.length > 0) ||
      (willAskAgent && hasEnabledSkills) ||
      (willAskAgent && canVerification && !activeTaskId);

    // Reset mobile composer popovers when leaving compact mode or switching away from agent mode.
    useEffect(() => {
      if (!isCompact) {
        setToolsOpen(false);
        setModeOpen(false);
      }
    }, [isCompact]);

    useEffect(() => {
      if (!willAskAgent) {
        setToolsOpen(false);
        setModeOpen(false);
      }
    }, [willAskAgent]);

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
        setSuggest((prev) =>
          prev?.kind === "skill" ? null : { kind: "skill", start: 0, query: "" },
        );
        setSuggestIdx(0);
        textareaRef.current?.focus();
        return;
      }
      if (/(?:^|\s)\/\s*$/.test(draft)) {
        const normalized = draft.replace(/\/\s+$/, "/");
        if (normalized !== draft) setDraft(normalized);
        const slashIdx = normalized.lastIndexOf("/");
        setSuggest((prev) =>
          prev?.kind === "skill"
            ? null
            : { kind: "skill", start: slashIdx, query: "" },
        );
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
        return activeMode === "Auto" ? "The agent will answer in this room" : `The agent will answer in this room · ${activeMode}`;
      }
      if (effectiveAudience.mentions.length > 0) {
        return `Messaging teammates (will notify ${effectiveAudience.mentions.map((m) => `@${m}`).join(", ")}) — the agent won't answer`;
      }
      return "Messaging teammates — the agent won't answer";
    }, [effectiveAudience, willAskAgent, activeMode]);

    return (
      <div className="composer-wrap" data-testid="conclave-composer">
        {/* Active slash-skill parameter drawer */}
        {activeSkill && (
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
                      onChange={(e) =>
                        setSkillValues((v) => ({ ...v, [p.name]: e.target.value }))
                      }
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
                      onChange={(e) =>
                        setSkillValues((v) => ({ ...v, [p.name]: e.target.value }))
                      }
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
        )}

        {/* Autocomplete popup */}
        {suggest && suggestItems.length > 0 && (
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
        )}

        {/* Main unified Open Paper pill composer */}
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
          {/* Clear two-way People vs Agent choice in shared rooms */}
          {!isPersonal && space && (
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
              <span className="audience-hint" data-testid="composer-audience-hint" title="Switch with ⇧⌘M or Ctrl+Shift+M">
                {audienceStatus}
              </span>
            </div>
          )}

          {/* Staged attachments */}
          {(stagedFiles.length > 0 || stagedArtifacts.length > 0) && (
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
                    onClick={() =>
                      setStagedArtifacts((prev) => prev.filter((x) => x.artifact_id !== a.artifact_id))
                    }
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {attachmentNotice && (
            <div
              className="composer-attachment-notice"
              role="status"
              data-testid="composer-attachment-notice"
            >
              <AlertTriangle size={13} className="shrink-0" />
              <span>{attachmentNotice}</span>
            </div>
          )}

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
              detectSuggest(
                e.currentTarget.value,
                e.currentTarget.selectionStart ?? e.currentTarget.value.length,
              )
            }
            onKeyDown={handleKeyDown}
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
            )}

            <div className="composer-compact-left">
              {hasCompactMenuExtras ? (
                <Popover.Root open={toolsOpen} onOpenChange={handlePopoverOpenChange(setToolsOpen)}>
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
                      )}
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>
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
                <Popover.Root open={modeOpen} onOpenChange={handlePopoverOpenChange(setModeOpen)}>
                  <Popover.Trigger asChild>
                    <button
                      type="button"
                      className={cn(
                        "compact-mode-trigger",
                        (!isCompact || effectiveRole !== "lead") && "is-active",
                      )}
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
            </div>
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
  },
);
