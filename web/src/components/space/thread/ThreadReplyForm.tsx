import { ModeSelect } from "@/components/ui/ModeSelect";
import { Button } from "@/components/ui/Button";
import { CheckAnswerToggle } from "@/components/verification/settings/CheckAnswerToggle";
import type { AudienceMode, ReviewRole } from "@/lib/review/review-types";
import { cn } from "@/lib/utils";
import { Bot, Send, AlertTriangle } from "lucide-react";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { useThreadReplying } from "./hooks/useThreadReplying";
import { ThreadReplyInput } from "./ThreadReplyInput";

type ThreadMentionListProps = {
  mentionCandidates: { key: string; label: string; detail: string }[];
  mentionIdx: number;
  applyMention: (item: { label: string }) => void;
};
export function ThreadMentionList({ mentionCandidates, mentionIdx, applyMention }: ThreadMentionListProps) {
  return (
    <div className="review-mention-pop" role="listbox" aria-label="Mention suggestions">
      {mentionCandidates.map((item, i) => (
        <button
          key={item.key}
          type="button"
          role="option"
          aria-selected={i === mentionIdx}
          className={cn("suggest-item", i === mentionIdx && "is-active")}
          onMouseDown={(e) => {
            e.preventDefault();
            applyMention(item);
          }}
        >
          <span className="suggest-lbl">{item.label}</span>
          <span className="suggest-det">{item.detail}</span>
        </button>
      ))}
    </div>
  );
}
type ReplyAudienceBarProps = {
  chooseAudience: (next: AudienceMode) => void;
  role: ReviewRole;
  setRole: Dispatch<SetStateAction<ReviewRole>>;
  effectiveAudience: {
    to: AudienceMode;
    role: ReviewRole | null;
    triggeredByMention: boolean;
    mentions: string[];
  };
  willAskAgent: boolean;
};
export function ReplyAudienceBar({
  chooseAudience,
  role,
  setRole,
  effectiveAudience,
  willAskAgent,
}: ReplyAudienceBarProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 6,
        flexWrap: "wrap",
      }}
    >
      <div className="seg" role="radiogroup" aria-label="Thread recipient">
        <button
          type="button"
          role="radio"
          aria-checked={!willAskAgent}
          className={cn(!willAskAgent && "on")}
          onClick={() => chooseAudience("people")}
        >
          <span>Message people</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={willAskAgent}
          className={cn(willAskAgent && "on")}
          onClick={() => chooseAudience("agent")}
        >
          <span>Ask the agent</span>
        </button>
      </div>
      {willAskAgent && (
        <ModeSelect className="version-select" value={effectiveAudience.role ?? role} onChange={setRole} />
      )}
    </div>
  );
}
type ReplyActionsProps = {
  spaceId: string;
  text: string;
  threadReplying: ReturnType<typeof useThreadReplying>;
  willAskAgent: boolean;
};
export function ReplyActions({ spaceId, text, threadReplying, willAskAgent }: ReplyActionsProps) {
  const { effectiveAudience, checkAnswer, setCheckAnswer } = threadReplying;

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 6,
        flexWrap: "wrap",
      }}
    >
      <span className="lbl" style={{ fontSize: 11 }}>
        {effectiveAudience.triggeredByMention
          ? "The agent will answer"
          : willAskAgent
            ? "The agent will answer"
            : "The agent won't answer"}
      </span>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {willAskAgent && (
          <CheckAnswerToggle spaceId={spaceId} checked={checkAnswer} onChange={setCheckAnswer} />
        )}
        <Button type="submit" size="sm" variant={willAskAgent ? "accent" : "default"} disabled={!text.trim()}>
          {willAskAgent ? <Bot size={12} /> : <Send size={12} />}
          {willAskAgent ? "Ask agent" : "Send reply"}
        </Button>
      </div>
    </div>
  );
}
type ThreadReplyFormProps = {
  spaceId: string;
  isPersonal: boolean;
  text: string;
  setText: Dispatch<SetStateAction<string>>;
  chooseAudience: (next: AudienceMode) => void;
  signalTyping: (active: boolean) => void;
  threadNotice: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  role: ReviewRole;
  setRole: Dispatch<SetStateAction<ReviewRole>>;
  threadReplying: ReturnType<typeof useThreadReplying>;
};
export function ThreadReplyForm({
  spaceId,
  isPersonal,
  text,
  setText,
  chooseAudience,
  signalTyping,
  threadNotice,
  inputRef,
  role,
  setRole,
  threadReplying,
}: ThreadReplyFormProps) {
  const { effectiveAudience, threadMentions, applyMention, sendReply } = threadReplying;

  const { willAskAgent, mention, mentionCandidates, mentionIdx } = threadMentions;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void sendReply();
      }}
      className="thread-composer"
      style={{ position: "relative" }}
    >
      {mention && mentionCandidates.length > 0 && (
        <ThreadMentionList
          mentionCandidates={mentionCandidates}
          mentionIdx={mentionIdx}
          applyMention={applyMention}
        />
      )}

      {!isPersonal && (
        <ReplyAudienceBar
          chooseAudience={chooseAudience}
          role={role}
          setRole={setRole}
          effectiveAudience={effectiveAudience}
          willAskAgent={willAskAgent}
        />
      )}

      {threadNotice && (
        <div className="composer-attachment-notice" role="status" data-testid="thread-visibility-notice">
          <AlertTriangle size={13} className="shrink-0" />
          <span>{threadNotice}</span>
        </div>
      )}

      <ThreadReplyInput
        text={text}
        setText={setText}
        signalTyping={signalTyping}
        inputRef={inputRef}
        threadNotice={threadNotice}
        threadReplying={threadReplying}
      />

      <ReplyActions
        spaceId={spaceId}
        text={text}
        threadReplying={threadReplying}
        willAskAgent={willAskAgent}
      />
    </form>
  );
}
