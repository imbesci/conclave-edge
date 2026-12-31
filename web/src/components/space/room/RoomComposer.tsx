import { type ModelsCatalog, api } from "@/lib/api";
import type { RefObject } from "react";
import { SpaceComposer } from "../composer/SpaceComposer";
import { useRoomState } from "./hooks/useRoomState";
import { useModelPreference } from "./hooks/useModelPreference";
import { useRoomActions } from "./hooks/useRoomActions";

type RoomComposerProps = {
  spaceId: string;
  me: string;
  modelsCatalog: ModelsCatalog | undefined;
  room: ReturnType<typeof useRoomState>;
  modelPreference: ReturnType<typeof useModelPreference>;
  lastSpaceIdRef: RefObject<string>;
  roomActions: ReturnType<typeof useRoomActions>;
};
export function RoomComposer({
  spaceId,
  me,
  modelsCatalog,
  room,
  modelPreference,
  lastSpaceIdRef,
  roomActions,
}: RoomComposerProps) {
  const { activeTaskId, roomMessaging, uploading } = roomActions;

  const { handleSend, sending, handleRunSkill, handleSteer, handleCancelTask } = roomMessaging;

  const { modelPref, handleModelPrefChange, composerRef, liveRef } = modelPreference;

  const { files, setFiles, space, skills } = room;

  return (
    <SpaceComposer
      ref={composerRef}
      me={me}
      roomId={spaceId}
      space={space}
      skills={skills}
      files={files}
      activeTaskId={activeTaskId}
      sending={sending}
      uploading={uploading}
      modelsCatalog={modelsCatalog}
      modelPref={modelPref}
      onModelPrefChange={handleModelPrefChange}
      onTypingChange={(t) => liveRef.current?.sendTyping(t)}
      onSend={handleSend}
      onSteer={handleSteer}
      onCancelActive={activeTaskId ? () => void handleCancelTask(activeTaskId) : undefined}
      onFilesBrought={() => {
        const sid = spaceId;
        void api.artifacts(sid).then((arts) => {
          if (lastSpaceIdRef.current === sid) setFiles(arts);
        });
      }}
      onRunSkill={handleRunSkill}
    />
  );
}
