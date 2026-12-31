import { MessageActionSlots } from "@/components/slots/message-slots";
import { Menu, MenuItem } from "@/components/ui/Menu";
import type { Message, RoomMemory } from "@/lib/api";
import { time } from "@/lib/format/times";
import { Check, Copy, GitBranch, GitFork, MessageSquare, Pin, RotateCcw, Share2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { ActBtn } from "./ActBtn";
import { useAnswerFiles } from "./hooks/useAnswerFiles";

type AnswerActionBarProps = {
  message: Message;
  pinnedMemory: RoomMemory | undefined;
  inThread: boolean;
  onOpenThread: ((message: Message) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onShare: ((message: Message) => void) | undefined;
  onDiverge: ((message: Message) => void) | undefined;
  onLineage: ((message: Message) => void) | undefined;
  onRerun: ((message: Message) => void) | undefined;
  answerFiles: ReturnType<typeof useAnswerFiles>;
  setMenuSlot: Dispatch<SetStateAction<HTMLElement | null>>;
};

export function AnswerActionBar({
  message,
  pinnedMemory,
  inThread,
  onOpenThread,
  onPin,
  onUnpin,
  onShare,
  onDiverge,
  onLineage,
  onRerun,
  answerFiles,
  setMenuSlot,
}: AnswerActionBarProps) {
  const { copied, copyAnswer, turnModelMeta } = answerFiles;

  return (
    <div className="ai-actions">
      <ActBtn
        icon={copied ? <Check size={14} /> : <Copy size={14} />}
        label={copied ? "Copied" : "Copy"}
        onClick={() => void copyAnswer()}
      />
      {!inThread && onOpenThread && (
        <ActBtn
          icon={<MessageSquare size={14} />}
          label={`Reply${message.reply_count ? ` (${message.reply_count})` : ""}`}
          onClick={() => onOpenThread(message)}
        />
      )}
      {onShare && <ActBtn icon={<Share2 size={14} />} label="Share" onClick={() => onShare(message)} />}
      {!inThread && onRerun && (message.task_id || message.body?.origin_prompt) && (
        <ActBtn
          icon={<RotateCcw size={14} />}
          label={message.body?.origin_space_id ? "Re-run in room" : "Regenerate"}
          onClick={() => onRerun(message)}
        />
      )}
      {pinnedMemory && onUnpin && (
        <ActBtn
          icon={<Pin size={14} />}
          label="Pinned"
          title="Pinned for the agents. Click to unpin."
          active
          onClick={() => onUnpin(pinnedMemory.memory_id)}
        />
      )}
      <Menu label="More actions" slotRef={setMenuSlot}>
        {onPin && !pinnedMemory && (
          <MenuItem
            icon={<Pin size={14} />}
            title="Agents in this room will keep this message in mind"
            onClick={() => onPin(message)}
          >
            Pin for the agents
          </MenuItem>
        )}
        {!inThread && onDiverge && (
          <MenuItem
            icon={<GitBranch size={14} />}
            title="Start a private chat from this point"
            onClick={() => onDiverge(message)}
          >
            Branch into a new chat
          </MenuItem>
        )}
        {onLineage && (
          <MenuItem icon={<GitFork size={14} />} onClick={() => onLineage(message)}>
            See how it was made
          </MenuItem>
        )}
      </Menu>
      <MessageActionSlots message={message} />
      <span className="turn-model-meta">
        {[time(message.created_at), turnModelMeta].filter(Boolean).join(" · ")}
      </span>
    </div>
  );
}
