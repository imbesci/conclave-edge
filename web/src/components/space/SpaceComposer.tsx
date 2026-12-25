import {
  AlertTriangle,
  ArrowUp,
  Bot,
  Code2,
  FileSearch,
  Paperclip,
  Send,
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
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";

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
import { cn, formatBytes } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { CheckAnswerToggle } from "../verification/CheckAnswerToggle";
import { ModelPickerPopover } from "./ModelPickerPopover";

export type AgentRole = "lead" | "analyst" | "researcher" | "reviewer";

export type SpaceComposerHandle = {
  stageFiles: (list: FileList | File[]) => void;
  stageArtifactForSandbox: (artifact: Artifact) => void;
  setPromptAndFocus: (prompt: string, role?: AgentRole) => void;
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

const ROLES: {
  id: AgentRole;
  label: string;
  short: string;
  hint: string;
  icon: typeof Sparkles;
}[] = [
  {
    id: "lead",
    label: "@lead",
    short: "Auto",
    hint: "Orchestrates tools & specialists automatically",
    icon: Sparkles,
  },
  {
    id: "analyst",
    label: "@analyst",
    short: "Sandbox",
    hint: "Python sandbox, charts, Excel/DOCX/PPTX deliverables",
    icon: Code2,
  },
  {
    id: "researcher",
    label: "@researcher",
    short: "Research",
    hint: "Deep search across warehouse, docs & room files",
    icon: FileSearch,
  },
  {
    id: "reviewer",
    label: "@reviewer",
    short: "Audit",
    hint: "Fact-checks citations, math & policy compliance",
    icon: ShieldCheck,
  },
];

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
    existingArtifactIds: string[];
    checkAnswer?: boolean;
  }) => Promise<boolean>;
  /** "ended" when that run is over: the text then goes out as a new question. */
  onSteer: (text: string, mode: "steer" | "follow_up") => Promise<boolean | "ended">;
  onCancelActive?: () => void;
  onRunSkill: (payload: {
    skill: Skill;
    values: Record<string, string>;
    extraNote: string;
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

    const isPersonal = space?.kind === "personal";
    const memberCount = space?.people?.length ?? space?.members?.length ?? 1;

    const draftKey = roomDraftKey(me, roomId);
    const [draft, setDraft] = useState(() => readDraft(draftKey).text);
    const [audience, setAudience] = useState<AudienceMode>(() =>
      loadRoomAudience(me, space?.space_id ?? "", space?.kind, memberCount),
    );
    const [role, setRole] = useState<AgentRole>("lead");
    const [checkAnswer, setCheckAnswer] = useState(false);
    const [stagedFiles, setStagedFiles] = useState<File[]>(() => readDraft(draftKey).files);
    const [stagedArtifacts, setStagedArtifacts] = useState<Artifact[]>(() => readDraft(draftKey).artifacts);
    /** The room that what is in the box belongs to. */
    const draftKeyRef = useRef(draftKey);
    /** A question handed over from search while the room was still loading. */
    const askAgentRef = useRef(false);
    const [attachmentNotice, setAttachmentNotice] = useState("");
    const [hiddenFrom, setHiddenFrom] = useState<{ principal_id: string; display_name: string }[]>([]);
    const prevFilesIdsRef = useRef<Set<string>>(new Set());

    // Slash skill parameter form
    const [activeSkill, setActiveSkill] = useState<Skill | null>(null);
    const [skillValues, setSkillValues] = useState<Record<string, string>>({});
    const [skillNote, setSkillNote] = useState("");
    const [runningSkill, setRunningSkill] = useState(false);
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
      el.style.height = `${Math.min(200, Math.max(40, el.scrollHeight))}px`;
    }, []);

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

    const dismissEscape = useCallback((): boolean => {
      if (suggest) {
        setSuggest(null);
        return true;
      }
      if (activeSkill) {
        setActiveSkill(null);
        return true;
      }
      return false;
    }, [suggest, activeSkill]);

    useImperativeHandle(
      ref,
      () => ({
        stageFiles,
        stageArtifactForSandbox,
        setPromptAndFocus,
        dismissEscape,
      }),
      [stageFiles, stageArtifactForSandbox, setPromptAndFocus, dismissEscape],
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
          ...ROLES.map((r) => ({
            kind: "mention" as const,
            key: `role:${r.id}`,
            label: r.label,
            detail: r.hint,
            insert: `${r.label} `,
          })),
        ];
        const ordered = audience === "people" ? [...peopleItems, ...roleItems] : [...roleItems, ...peopleItems];
        return ordered
          .filter((i) => !q || i.label.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q))
          .slice(0, 8);
      }
      if (suggest.kind === "skill") {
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
    }, [suggest, space?.people, me, hiddenIds, skills, files, audience]);

    const applySuggest = (item: SuggestItem) => {
      if (!suggest) return;
      const el = textareaRef.current;
      const cursor = el?.selectionStart ?? draft.length;
      const head = draft.slice(0, suggest.start);
      const tail = draft.slice(cursor);

      if (item.kind === "skill" && item.skill) {
        setSuggest(null);
        if (item.skill.parameters.length > 0) {
          const defaults: Record<string, string> = {};
          for (const p of item.skill.parameters) defaults[p.name] = p.default ?? "";
          setActiveSkill(item.skill);
          setSkillValues(defaults);
          setSkillNote("");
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

      const roleMatch = /^@(lead|analyst|researcher|reviewer)\s*$/.exec(item.insert);
      if (roleMatch) setRole(roleMatch[1] as AgentRole);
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
    const effectiveRole: AgentRole = effectiveAudience.role ?? role;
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

    const submitMessage = async () => {
      const trimmed = draft.trim();
      if (!trimmed && stagedFiles.length === 0) return;
      if (!space || sending || uploading || steering) return;
      const key = draftKeyRef.current;
      const sent: Draft = { text: draft, files: stagedFiles, artifacts: stagedArtifacts };

      // Unified steering: when an agent run is in flight and user is talking to the agent, steer or queue follow-up
      if (activeTaskId && willAskAgent && trimmed && stagedFiles.length === 0) {
        setSteering(true);
        try {
          const ok = await onSteer(trimmed, steerMode);
          if (ok === true) {
            removeSent(key, { ...sent, artifacts: [] });
            signalTyping(false);
          }
          if (ok !== "ended") return;
        } finally {
          setSteering(false);
        }
      }

      // Check for leading /slug skill match
      if (trimmed.startsWith("/") && willAskAgent) {
        const slugMatch = /^\/([a-z0-9_-]+)(?:\s+([\s\S]*))?$/i.exec(trimmed);
        if (slugMatch) {
          const matched = skills.find(
            (s) => s.enabled && s.slug.toLowerCase() === slugMatch[1]!.toLowerCase(),
          );
          if (matched) {
            if (matched.parameters.length > 0 && !slugMatch[2]?.trim()) {
              const defaults: Record<string, string> = {};
              for (const p of matched.parameters) defaults[p.name] = p.default ?? "";
              setActiveSkill(matched);
              setSkillValues(defaults);
              setSkillNote("");
              setDraft("");
              return;
            }
            const ok = await onRunSkill({
              skill: matched,
              values: {},
              extraNote: slugMatch[2]?.trim() ?? "",
              existingArtifactIds: stagedArtifacts.map((a) => a.artifact_id),
            });
            if (ok) {
              removeSent(key, sent);
              signalTyping(false);
            }
            return;
          }
        }
      }

      signalTyping(false);
      const selectedTo: AudienceMode = isPersonal ? "agent" : audience;
      const ok = await onSend({
        text: trimmed,
        to: selectedTo,
        asAgent: willAskAgent,
        role: effectiveRole,
        files: stagedFiles,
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
      const sent: Draft = { text: "", files: [], artifacts: stagedArtifacts };
      setRunningSkill(true);
      try {
        const ok = await onRunSkill({
          skill: activeSkill,
          values: skillValues,
          extraNote: skillNote.trim(),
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

    const activeRoleMeta = ROLES.find((r) => r.id === effectiveRole) ?? ROLES[0]!;
    const hasInput = Boolean(draft.trim() || stagedFiles.length > 0);
    const placeholder =
      activeTaskId && willAskAgent
        ? steerMode === "follow_up"
          ? "Queue a follow-up for after the current step finishes…"
          : "Steer the live agent without stopping it…"
        : isPersonal
          ? "Ask the agent anything, type / for a skill, or # to attach a file…"
          : willAskAgent
            ? `Ask ${activeRoleMeta.label} (${activeRoleMeta.short}), type / for a skill, or # to attach a file…`
            : "Message teammates in this room (type @ to notify someone, or @agent to ask the agent)…";

    const audienceStatus = useMemo(() => {
      if (effectiveAudience.triggeredByMention) {
        return `Mentioning @${effectiveAudience.role} will ask the agent to answer`;
      }
      if (willAskAgent) {
        return `Asking ${activeRoleMeta.label} — the agent will answer in this room`;
      }
      if (effectiveAudience.mentions.length > 0) {
        return `Messaging teammates (will notify ${effectiveAudience.mentions.map((m) => `@${m}`).join(", ")}) — the agent won't answer`;
      }
      return "Messaging teammates — the agent won't answer";
    }, [effectiveAudience, willAskAgent, activeRoleMeta.label]);

    const shortcutLabel =
      typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "⇧⌘M" : "Ctrl+Shift+M";

    return (
      <div className="composer-wrap" data-testid="conclave-composer">
        {/* Active slash-skill parameter drawer */}
        {activeSkill && (
          <form className="skill-runner-bar" onSubmit={(e) => void submitActiveSkill(e)}>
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
                  placeholder="Any extra context for this run…"
                />
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button type="submit" size="sm" variant="accent" disabled={runningSkill}>
                <Sparkles size={13} />
                {runningSkill ? "Starting…" : `Run /${activeSkill.slug}`}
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

        {/* Main unified composer form */}
        <form
          className={cn("composer", !isPersonal && "is-shared", !willAskAgent && "is-people-mode")}
          onSubmit={(e) => {
            e.preventDefault();
            void submitMessage();
          }}
        >
          {/* Clear two-way People vs Agent choice in shared rooms */}
          {!isPersonal && space && (
            <div className="audience-bar" data-testid="composer-audience-bar">
              <div
                className="audience-switch"
                role="radiogroup"
                aria-label="Choose who receives this message"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={!willAskAgent}
                  className={cn("audience-btn is-people", !willAskAgent && "is-on")}
                  title={`Message teammates without starting the agent (${shortcutLabel})`}
                  onClick={() => chooseAudience("people")}
                >
                  <Users size={12} />
                  <span>Message people</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={willAskAgent}
                  className={cn("audience-btn", willAskAgent && "is-on")}
                  title={`Ask the agent to answer in this room (${shortcutLabel})`}
                  onClick={() => chooseAudience("agent")}
                >
                  <Bot size={12} />
                  <span>Ask the agent</span>
                </button>
              </div>
              <span className="audience-hint" data-testid="composer-audience-hint">
                {audienceStatus} ·{" "}
                <kbd className="audience-kbd">{shortcutLabel}</kbd>
              </span>
            </div>
          )}

          {/* Compact steering indicator bar when run is active and talking to agent */}
          {activeTaskId && willAskAgent && (
            <div className="steer-composer-bar" style={{ justifyContent: "space-between", gap: 8 }}>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span className="dot running" />
                <span className="lbl" style={{ fontWeight: 600 }}>
                  {steerMode === "follow_up"
                    ? "Agent is working — message will queue as a follow-up"
                    : "Agent is working — messages sent here will steer the live run"}
                </span>
              </div>
              <div style={{ display: "inline-flex", gap: 4 }}>
                <button
                  type="button"
                  className={cn("role-pill", steerMode === "steer" && "is-on")}
                  onClick={() => setSteerMode("steer")}
                  title="Inject immediately between tool calls"
                >
                  Steer now
                </button>
                <button
                  type="button"
                  className={cn("role-pill", steerMode === "follow_up" && "is-on")}
                  onClick={() => setSteerMode("follow_up")}
                  title="Wait until the agent finishes its current turn"
                >
                  Queue follow-up
                </button>
              </div>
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

          <div className="composer-foot">
            <div className="composer-left-tools">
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
              <button
                type="button"
                className="icon-tool-btn attach-btn"
                title="Attach files to this room"
                aria-label="Attach files"
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip size={15} />
              </button>

              {/* Agent role selector pills */}
              {willAskAgent && (
                <div className="role-pills" role="radiogroup" aria-label="Agent specialist mode">
                  {ROLES.map((r) => {
                    const Icon = r.icon;
                    const active = effectiveRole === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        title={`${r.label} — ${r.hint}`}
                        className={cn("role-pill", active && "is-on")}
                        onClick={() => setRole(r.id)}
                      >
                        <Icon size={12} />
                        <span>{r.short}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {willAskAgent && skills.filter((s) => s.enabled).length > 0 && (
                <button
                  type="button"
                  className="icon-tool-btn wand-btn"
                  title="Browse slash skills (/)"
                  aria-label="Insert slash skill"
                  onClick={() => {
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
                  }}
                >
                  <Wand2 size={14} />
                </button>
              )}
            </div>

            <div className="composer-right-tools">
              {willAskAgent && (
                <div className="composer-verify-slot" data-slot="composer-verify">
                  {!activeTaskId && (
                    <CheckAnswerToggle
                      spaceId={space?.space_id}
                      checked={checkAnswer}
                      onChange={setCheckAnswer}
                      disabled={sending || uploading}
                    />
                  )}
                </div>
              )}
              {willAskAgent && (
                <ModelPickerPopover
                  me={me}
                  catalog={modelsCatalog}
                  pref={modelPref}
                  onChange={onModelPrefChange}
                />
              )}

              <div className="composer-submit-group">
                {activeTaskId && !hasInput && onCancelActive ? (
                  <button
                    type="button"
                    className="send-btn is-stop"
                    aria-label="Stop running agent"
                    title="Stop running agent"
                    onClick={onCancelActive}
                  >
                    <Square size={11} />
                    <span>Stop</span>
                  </button>
                ) : (
                  <>
                    {activeTaskId && onCancelActive && (
                      <button
                        type="button"
                        className="btn small"
                        aria-label="Stop running agent"
                        title="Stop running agent"
                        onClick={onCancelActive}
                      >
                        <Square size={11} />
                        Stop
                      </button>
                    )}
                    <button
                      type="submit"
                      className="send-btn"
                      disabled={!hasInput || !space || sending || uploading || steering}
                      title={
                        !willAskAgent
                          ? "Send message to teammates"
                          : activeTaskId
                            ? steerMode === "follow_up"
                              ? "Queue follow-up for running agent"
                              : "Steer live agent"
                            : `Ask ${activeRoleMeta.label}`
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
                        <span className="dot running" style={{ background: "#fff" }} />
                      ) : !willAskAgent ? (
                        <>
                          <Send size={12} />
                          <span>Send</span>
                        </>
                      ) : activeTaskId ? (
                        <>
                          <span>{steerMode === "follow_up" ? "Queue" : "Steer"}</span>
                          <ArrowUp size={13} />
                        </>
                      ) : (
                        <>
                          <Bot size={13} />
                          <span>Ask agent</span>
                          <ArrowUp size={13} />
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </form>
      </div>
    );
  },
);
