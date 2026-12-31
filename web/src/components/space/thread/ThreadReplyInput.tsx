import type { Dispatch, SetStateAction, RefObject } from "react";
import { useThreadReplying } from "./hooks/useThreadReplying";

type ThreadReplyInputProps = {
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  signalTyping: (active: boolean) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  threadNotice: string;
  threadReplying: ReturnType<typeof useThreadReplying>;
};

export function ThreadReplyInput({
  text,
  setText,
  signalTyping,
  inputRef,
  threadNotice,
  threadReplying,
}: ThreadReplyInputProps) {
  const { threadMentions, applyMention, sendReply } = threadReplying;

  const { willAskAgent, mention, setMention, mentionCandidates, mentionIdx, setMentionIdx, detectMention } =
    threadMentions;

  return (
    <textarea
      ref={inputRef}
      rows={2}
      value={text}
      onChange={(e) => {
        const v = e.target.value;
        setText(v);
        detectMention(v, e.target.selectionStart ?? v.length);
        signalTyping(v.trim().length > 0);
      }}
      onKeyDown={(e) => {
        if (mention && mentionCandidates.length > 0) {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setMentionIdx((i) => (i + 1) % mentionCandidates.length);
            return;
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setMentionIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
            return;
          }
          if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
            e.preventDefault();
            applyMention(mentionCandidates[mentionIdx] ?? mentionCandidates[0]!);
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            setMention(null);
            return;
          }
        }
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          void sendReply();
        }
      }}
      placeholder={
        willAskAgent
          ? threadNotice
            ? "Ask the agent (include any context it needs from earlier in this thread)…"
            : "Ask the agent using context up to this message…"
          : "Reply to teammates, or @agent to ask the agent…"
      }
      aria-label={willAskAgent ? "Ask the agent in thread" : "Reply to teammates in thread"}
      className="thread-composer-input"
    />
  );
}
