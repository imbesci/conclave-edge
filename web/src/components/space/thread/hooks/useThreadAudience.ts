import type { Message, Person } from "@/lib/api";
import { onDraftSent, readDraft } from "@/lib/rooms/drafts";
import { loadRoomAudience, saveRoomAudience } from "@/lib/review/audience";
import { type AudienceMode } from "@/lib/review/review-types";
import { nameOf } from "@/lib/format/avatars";
import {
  type Dispatch,
  type SetStateAction,
  type RefObject,
  useRef,
  useEffect,
  useState,
  useCallback,
} from "react";

type UseThreadAudienceOptions = {
  spaceId: string;
  me: string;
  spaceKind: "personal" | "private" | "division" | undefined;
  rootMessage: Message;
  people: Person[];
  onTypingChange: ((typing: boolean) => void) | undefined;
  isPersonal: boolean;
  draftKey: string;
  setText: Dispatch<SetStateAction<string>>;
};
type UseAudienceChoiceOptions = {
  spaceId: string;
  me: string;
  spaceKind: "personal" | "private" | "division" | undefined;
  rootMessage: Message;
  people: Person[];
  onTypingChange: ((typing: boolean) => void) | undefined;
  isPersonal: boolean;
  draftKey: string;
  setText: Dispatch<SetStateAction<string>>;
};

function useAudienceChoice(options: UseAudienceChoiceOptions): {
  mountedRef: RefObject<boolean>;
  rootText: string;
  rootAuthorName: string;
  audience: AudienceMode;
  setAudience: Dispatch<SetStateAction<AudienceMode>>;
  chooseAudience: (next: AudienceMode) => void;
  signalTyping: (active: boolean) => void;
  scrollRef: RefObject<HTMLDivElement | null>;
  scrollToBottom: () => void;
} {
  const { spaceId, me, spaceKind, rootMessage, people, onTypingChange, isPersonal, draftKey, setText } =
    options;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(
    () =>
      onDraftSent((key) => {
        if (key !== draftKey) return;
        setText(readDraft(key).text);
      }),
    [draftKey],
  );
  const rootText = String(rootMessage.body?.text ?? rootMessage.body?.prompt ?? "").trim();
  const rootAuthorName =
    rootMessage.kind === "agent"
      ? rootMessage.author && rootMessage.author !== "agent"
        ? "Agent"
        : "Conclave Agent"
      : String(rootMessage.body?.author_name || nameOf(people, rootMessage.author));
  const [audience, setAudience] = useState<AudienceMode>(() =>
    loadRoomAudience(me, spaceId, spaceKind, people.length),
  );
  const chooseAudience = useCallback(
    (next: AudienceMode) => {
      if (isPersonal) return;
      setAudience(next);
      saveRoomAudience(me, spaceId, next);
    },
    [isPersonal, me, spaceId],
  );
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);
  return {
    mountedRef,
    rootText,
    rootAuthorName,
    audience,
    setAudience,
    chooseAudience,
    signalTyping,
    scrollRef,
    scrollToBottom,
  };
}

export function useThreadAudience({
  spaceId,
  me,
  spaceKind,
  rootMessage,
  people,
  onTypingChange,
  isPersonal,
  draftKey,
  setText,
}: UseThreadAudienceOptions): {
  mountedRef: RefObject<boolean>;
  rootText: string;
  rootAuthorName: string;
  audience: AudienceMode;
  setAudience: Dispatch<SetStateAction<AudienceMode>>;
  chooseAudience: (next: AudienceMode) => void;
  signalTyping: (active: boolean) => void;
  scrollRef: RefObject<HTMLDivElement | null>;
  scrollToBottom: () => void;
} {
  const {
    mountedRef,
    rootText,
    rootAuthorName,
    audience,
    setAudience,
    chooseAudience,
    signalTyping,
    scrollRef,
    scrollToBottom,
  } = useAudienceChoice({
    spaceId,
    me,
    spaceKind,
    rootMessage,
    people,
    onTypingChange,
    isPersonal,
    draftKey,
    setText,
  });
  return {
    mountedRef,
    rootText,
    rootAuthorName,
    audience,
    setAudience,
    chooseAudience,
    signalTyping,
    scrollRef,
    scrollToBottom,
  };
}
