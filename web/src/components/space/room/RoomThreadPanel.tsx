import {
  ProofActionsContext,
  ProofActiveContext,
  ProofInspectorContext,
} from "@/components/verification/proof/ProofContext";
import type { ModelsCatalog, ThreadModelPref, LiveHandle, Message, PresenceViewer } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { RefObject } from "react";
import { SpaceThreadDrawer } from "../thread/SpaceThreadDrawer";
import { usePanelState } from "./hooks/usePanelState";
import { useRoomState } from "./hooks/useRoomState";
import { useRowActions } from "./hooks/useRowActions";
import { useTaskStreams } from "./hooks/useTaskStreams";

type RoomThreadPanelProps = {
  spaceId: string;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  panels: ReturnType<typeof usePanelState>;
  modelPref: ThreadModelPref;
  liveRef: RefObject<LiveHandle | null>;
  refreshSpaceData: (sid: string) => Promise<void>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
  liveMessageTick: number;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  taskStreams: ReturnType<typeof useTaskStreams>;
  liveThreadRoot: Message;
  handleCancelTask: (taskId: string) => Promise<void>;
  closed: boolean;
  rowActions: ReturnType<typeof useRowActions>;
  threadTyping: PresenceViewer[];
};
export function RoomThreadPanel({
  spaceId,
  me,
  modelsCatalog,
  onOpenTask,
  room,
  panels,
  modelPref,
  liveRef,
  refreshSpaceData,
  markThreadSeen,
  liveMessageTick,
  openArtifact,
  taskStreams,
  liveThreadRoot,
  handleCancelTask,
  closed,
  rowActions,
  threadTyping,
}: RoomThreadPanelProps) {
  const { files, approvals, space } = room;
  const { setThreadRoot, focusThreadReplyId, setFocusThreadReplyId, setLineageReq } = panels;
  const { taskStatusMap, startOf, threadStreams, pinnedByMessageId } = taskStreams;
  const {
    openCitation,
    stablePin,
    stableUnpin,
    stableShare,
    stableLineage,
    stableApprovalDecided,
    stableQuestionAnswered,
  } = rowActions;

  return (
    <ProofActionsContext value={null}>
      <ProofActiveContext value={null}>
        <ProofInspectorContext value={null}>
          <SpaceThreadDrawer
            readOnly={closed}
            key={liveThreadRoot.message_id}
            spaceId={spaceId}
            me={me}
            spaceKind={space?.kind}
            spaceEpoch={space?.current_epoch}
            rootMessage={liveThreadRoot}
            focusMessageId={focusThreadReplyId}
            replyCountHint={liveThreadRoot.reply_count ?? 0}
            liveMessageTick={liveMessageTick}
            people={space?.people ?? []}
            files={files}
            approvals={approvals}
            taskStatuses={taskStatusMap}
            modelsCatalog={modelsCatalog}
            pinnedByMessageId={pinnedByMessageId}
            typingInThread={threadTyping}
            modelPref={modelPref}
            streams={threadStreams}
            startOf={startOf}
            onTypingChange={(t) => liveRef.current?.sendTyping(t, liveThreadRoot.message_id)}
            onClose={() => {
              setThreadRoot(null);
              setFocusThreadReplyId(null);
            }}
            onReplied={() => void refreshSpaceData(spaceId)}
            onThreadSeen={markThreadSeen}
            onOpenArtifact={(id) => openArtifact(id)}
            onInspectCitation={(t) => openCitation(t, { fromThread: liveThreadRoot })}
            onOpenTask={onOpenTask}
            onCancelTask={(tid) => void handleCancelTask(tid)}
            onPin={closed ? undefined : stablePin}
            onUnpin={closed ? undefined : stableUnpin}
            onShare={stableShare}
            onLineage={stableLineage}
            onTaskLineage={(tid) => setLineageReq({ taskId: tid })}
            onApprovalDecided={stableApprovalDecided}
            onQuestionAnswered={stableQuestionAnswered}
          />
        </ProofInspectorContext>
      </ProofActiveContext>
    </ProofActionsContext>
  );
}
