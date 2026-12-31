import { removeRoomPendingSend } from "@/lib/rooms/pending-sends/room-sends";
import { nameOf } from "@/lib/format/avatars";
import { OptimisticMessageRow } from "../feed/OptimisticMessageRow";
import type { PendingMessageRowProps } from "./room-types";

export function PendingMessageRow({
  me,
  streams,
  composerRef,
  runOptimisticSend,
  stablePeople,
  opt,
}: PendingMessageRowProps) {
  return (
    <OptimisticMessageRow
      me={me}
      displayName={nameOf(stablePeople, me)}
      text={opt.text}
      attachments={opt.attachmentLabels}
      createdAt={opt.createdAt}
      asAgent={opt.asAgent}
      status={opt.status === "sent" ? "sending" : opt.status}
      showStartingIndicator={!opt.resolvedTaskId || !streams[opt.resolvedTaskId]}
      error={opt.error}
      onRetry={() => void runOptimisticSend(opt)}
      onEdit={
        opt.text || opt.files.length > 0 || opt.stagedArtifacts.length > 0
          ? () => {
              removeRoomPendingSend(opt.me, opt.spaceId, opt.clientId);
              composerRef.current?.restoreDraft({
                text: opt.text,
                files: opt.files,
                artifacts: opt.stagedArtifacts,
                to: opt.to,
                role: opt.role,
                checkAnswer: opt.checkAnswer,
              });
            }
          : undefined
      }
      onDismiss={() => removeRoomPendingSend(opt.me, opt.spaceId, opt.clientId)}
    />
  );
}
