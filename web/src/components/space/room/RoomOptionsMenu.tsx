import { Menu, MenuItem } from "@/components/ui/Menu";
import type { SpaceDetail } from "@/lib/api";
import type { RoomUnread } from "@/lib/notifications/notification-types";
import { Bell, BellOff, Download, Lock, Mail, Pencil, LogOut } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { useRoomLifecycle } from "./hooks/useRoomLifecycle";

type RoomOptionsMenuProps = {
  roomUnread: RoomUnread | undefined;
  onMarkRoomUnread: ((spaceId: string, messageId?: string) => void) | undefined;
  onToggleRoomMute: ((spaceId: string, muted: boolean) => void) | undefined;
  space: SpaceDetail;
  manualUnreadRef: RefObject<boolean>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  closed: boolean;
  roomLifecycle: ReturnType<typeof useRoomLifecycle>;
};

export function RoomOptionsMenu({
  roomUnread,
  onMarkRoomUnread,
  onToggleRoomMute,
  space,
  manualUnreadRef,
  setRenaming,
  closed,
  roomLifecycle,
}: RoomOptionsMenuProps) {
  const { closeRoom, exporting, exportRecord, handleLeaveSpace, setRenameDraft, renameOriginRef } =
    roomLifecycle;

  return (
    <Menu label="Room options" align="end" triggerClassName="head-icon-btn">
      {onToggleRoomMute && (
        <MenuItem
          icon={roomUnread?.muted ? <Bell size={14} /> : <BellOff size={14} />}
          title="Mentions still reach you while a room is muted"
          onClick={() => onToggleRoomMute(space.space_id, !roomUnread?.muted)}
        >
          {roomUnread?.muted ? "Unmute room" : "Mute room"}
        </MenuItem>
      )}
      {onMarkRoomUnread && (
        <MenuItem
          icon={<Mail size={14} />}
          onClick={() => {
            manualUnreadRef.current = true;
            onMarkRoomUnread(space.space_id);
          }}
        >
          Mark as unread
        </MenuItem>
      )}
      {space.kind === "personal" && (
        <MenuItem
          icon={<Pencil size={14} />}
          onClick={() => {
            renameOriginRef.current = space.name;
            setRenameDraft(space.name);
            setRenaming(true);
          }}
        >
          Rename
        </MenuItem>
      )}
      <MenuItem icon={<Download size={14} />} disabled={exporting} onClick={() => void exportRecord()}>
        Export record
      </MenuItem>
      {space.can_close && !closed && (
        <MenuItem icon={<Lock size={14} />} onClick={() => void closeRoom()}>
          Close room
        </MenuItem>
      )}
      {space.kind !== "personal" && (
        <MenuItem icon={<LogOut size={14} />} onClick={() => void handleLeaveSpace()}>
          Leave
        </MenuItem>
      )}
    </Menu>
  );
}
