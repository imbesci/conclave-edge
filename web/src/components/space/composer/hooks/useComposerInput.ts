import type { SpaceDetail, Artifact } from "@/lib/api";
import { saveRoomAudience, loadRoomAudience } from "@/lib/review/audience";
import { type AudienceMode } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, type RefObject, useEffect, useRef, useCallback } from "react";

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
type UseComposerTextareaOptions = {
  onTypingChange: ((typing: boolean) => void) | undefined;
  isCompact: boolean;
  isPersonal: boolean;
  audience: AudienceMode;
  chooseAudience: (next: AudienceMode) => void;
  draft: string;
  setStagedFiles: Dispatch<SetStateAction<File[]>>;
};

function useComposerTextarea({
  onTypingChange,
  isCompact,
  isPersonal,
  audience,
  chooseAudience,
  draft,
  setStagedFiles,
}: UseComposerTextareaOptions) {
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
  return { textareaRef, signalTyping, stageFiles };
}

export function useComposerInput({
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
  const { textareaRef, signalTyping, stageFiles } = useComposerTextarea({
    onTypingChange,
    isCompact,
    isPersonal,
    audience,
    chooseAudience,
    draft,
    setStagedFiles,
  });
  const stageArtifactForSandbox = useCallback((artifact: Artifact) => {
    setStagedArtifacts((prev) =>
      prev.some((a) => a.artifact_id === artifact.artifact_id) ? prev : [...prev, artifact],
    );
    textareaRef.current?.focus();
  }, []);
  return { textareaRef, signalTyping, stageFiles, stageArtifactForSandbox };
}
