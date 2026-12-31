import {
  type Skill,
  type ModelsCatalog,
  type ThreadModelPref,
  loadThreadModelPref,
  saveThreadModelPref,
  type LiveHandle,
} from "@/lib/api";
import { useUserPreferences } from "@/lib/account/preferences";
import {
  type ForwardedRef,
  type RefObject,
  useCallback,
  useState,
  useEffect,
  useRef,
  useImperativeHandle,
} from "react";
import type { MessageFeedHandle } from "../../feed/feed-types";
import type { SpaceComposerHandle } from "../../composer/composer-types";
import type { SpaceViewHandle } from "../room-types";

type UseModelPreferenceOptions = {
  spaceId: string;
  pendingPrompt: { id: number; text: string; skill?: Skill; send?: boolean } | null | undefined;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  ref: ForwardedRef<SpaceViewHandle>;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
};
export function useModelPreference({
  spaceId,
  pendingPrompt,
  me,
  modelsCatalog,
  ref,
  callbacksRef,
}: UseModelPreferenceOptions) {
  const { preferences: userPrefs } = useUserPreferences();
  const provider = modelsCatalog?.provider ?? "openrouter";
  const resolveEffectiveModelPref = useCallback((): ThreadModelPref => {
    const saved = loadThreadModelPref(me, spaceId, provider);
    let fallbackModel: string | null = null;
    const rawDefault = userPrefs.default_model.trim();
    if (rawDefault && provider !== "scripted") {
      const savedProvider =
        typeof userPrefs.extras?.default_model_provider === "string"
          ? userPrefs.extras.default_model_provider
          : "";
      const providerMatches = !savedProvider || savedProvider === provider;
      if (providerMatches) {
        fallbackModel = rawDefault;
      }
    }
    const enabled = (id: string | null) =>
      id && (!modelsCatalog || modelsCatalog.models.some((m) => m.id === id)) ? id : null;
    return {
      provider,
      modelId: enabled(saved.modelId) ?? enabled(fallbackModel),
      thinkingLevel: saved.thinkingLevel ?? (userPrefs.default_thinking || null),
    };
  }, [
    me,
    spaceId,
    provider,
    modelsCatalog,
    userPrefs.default_model,
    userPrefs.default_thinking,
    userPrefs.extras?.default_model_provider,
  ]);
  const [modelPref, setModelPref] = useState<ThreadModelPref>(resolveEffectiveModelPref);
  useEffect(() => {
    setModelPref(resolveEffectiveModelPref());
  }, [resolveEffectiveModelPref]);
  const handleModelPrefChange = (next: ThreadModelPref) => {
    setModelPref(next);
    saveThreadModelPref(me, spaceId, next);
  };
  const composerRef = useRef<SpaceComposerHandle>(null);
  const liveRef = useRef<LiveHandle | null>(null);
  useImperativeHandle(
    ref,
    () => ({
      reconnectLive: () => liveRef.current?.reconnect(),
      prefillPrompt: (prompt: string) => {
        composerRef.current?.setPromptAndFocus(prompt);
      },
    }),
    [],
  );
  useEffect(() => {
    if ((!pendingPrompt?.text && !pendingPrompt?.skill) || pendingPrompt.send) return;
    const timer = window.setTimeout(() => {
      if (pendingPrompt.skill) composerRef.current?.startSkill(pendingPrompt.skill);
      else composerRef.current?.setPromptAndFocus(pendingPrompt.text);
      callbacksRef.current.onConsumedPrompt?.();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [pendingPrompt?.id, pendingPrompt?.text, pendingPrompt?.skill]);
  const highlightTimerRef = useRef<number | undefined>(undefined);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const flashHighlight = useCallback((messageId: string) => {
    window.clearTimeout(highlightTimerRef.current);
    setHighlightedMessageId(messageId);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMessageId((cur) => (cur === messageId ? null : cur));
    }, 3600);
  }, []);
  useEffect(() => () => window.clearTimeout(highlightTimerRef.current), []);
  const feedListRef = useRef<MessageFeedHandle>(null);
  const scrollToBottom = useCallback((force = false) => {
    feedListRef.current?.scrollToBottom(force);
  }, []);
  return {
    modelPref,
    handleModelPrefChange,
    composerRef,
    liveRef,
    highlightedMessageId,
    setHighlightedMessageId,
    flashHighlight,
    feedListRef,
    scrollToBottom,
  };
}
