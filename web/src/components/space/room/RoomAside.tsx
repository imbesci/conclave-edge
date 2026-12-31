import { type SpaceDetail, type Message, api, setCachedSpace } from "@/lib/api";
import { getCacheEpoch } from "@/lib/http/cache-epoch";
import type { ReviewAnchor } from "@/lib/review/review-types";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { SpaceAside } from "../aside/SpaceAside";
import { useModelPreference } from "./hooks/useModelPreference";
import { usePanelState } from "./hooks/usePanelState";
import { useRoomActions } from "./hooks/useRoomActions";
import { useRoomState } from "./hooks/useRoomState";

type RoomAsideProps = {
  spaceId: string;
  focusNoteId: string | undefined;
  onRefreshSpaces: () => void;
  onApprovalsChanged: (() => void) | undefined;
  onOpenTask: (taskId: string) => void;
  room: ReturnType<typeof useRoomState>;
  space: SpaceDetail;
  lastSpaceIdRef: RefObject<string>;
  panels: ReturnType<typeof usePanelState>;
  modelPreference: ReturnType<typeof useModelPreference>;
  openArtifact: (
    id: string,
    page?: number | null,
    highlight?: string | null,
    ord?: number | null,
    opts?: { confirmed?: boolean; anchor?: ReviewAnchor | null; fromThread?: Message | null },
  ) => void;
  openQuestions: Message[];
  mobileAsideOpen: boolean;
  setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
  roomActions: ReturnType<typeof useRoomActions>;
};
export function RoomAside({
  spaceId,
  focusNoteId,
  onRefreshSpaces,
  onApprovalsChanged,
  onOpenTask,
  room,
  space,
  lastSpaceIdRef,
  panels,
  modelPreference,
  openArtifact,
  openQuestions,
  mobileAsideOpen,
  setMobileAsideOpen,
  roomActions,
}: RoomAsideProps) {
  const { handleUnpinMemory, handleRemoveScenario, handleUploadFromAside } = roomActions;

  const { files, memories, setMemories, approvals, setApprovals, tasks, bindings, setBindings, presence } =
    room;
  const { asideTab, setAsideTab, setInviteOpen, setDiffReq } = panels;
  const { composerRef, flashHighlight, feedListRef } = modelPreference;

  return (
    <SpaceAside
      space={space}
      files={files}
      memories={memories}
      focusNoteId={focusNoteId}
      tasks={tasks}
      approvals={approvals}
      questions={openQuestions}
      onShowMessage={(id) => {
        setMobileAsideOpen(false);
        flashHighlight(id);
        feedListRef.current?.scrollToMessage(id);
      }}
      presence={presence}
      bindings={bindings}
      mobileOpen={mobileAsideOpen}
      tab={asideTab}
      onTabChange={setAsideTab}
      onCloseMobile={() => setMobileAsideOpen(false)}
      onOpenArtifact={(id) => openArtifact(id)}
      onCompareFiles={(leftId, rightId) => setDiffReq({ kind: "files", spaceId, leftId, rightId })}
      onAttachArtifactToSandbox={(a) => composerRef.current?.stageArtifactForSandbox(a)}
      onOpenTask={onOpenTask}
      onUploadFiles={(fl) => void handleUploadFromAside(fl)}
      onOpenInvite={() => setInviteOpen(true)}
      onMemoriesChanged={() => {
        const sid = spaceId;
        const ep = getCacheEpoch();
        void api.memories(sid).then((m) => {
          if (lastSpaceIdRef.current !== sid) return;
          setMemories(m);
          setCachedSpace(sid, { memories: m }, ep);
        });
      }}
      onDeleteMemory={handleUnpinMemory}
      onRemoveScenario={handleRemoveScenario}
      onBindingsChanged={() => {
        const sid = spaceId;
        void api.channelBindings(sid).then((b) => {
          if (lastSpaceIdRef.current === sid) setBindings(b);
        });
      }}
      onApprovalsChanged={() => {
        const sid = spaceId;
        void api.approvals().then((a) => {
          if (lastSpaceIdRef.current !== sid) return;
          setApprovals(a.filter((x) => !x.space_id || x.space_id === sid));
        });
        (onApprovalsChanged ?? onRefreshSpaces)();
      }}
    />
  );
}
