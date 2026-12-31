import { Button } from "@/components/ui/Button";
import type { Message, StreamDraft } from "@/lib/api";
import { formatBadgeCount } from "@/lib/notifications/notifications-api";
import { type RoomUnread } from "@/lib/notifications/notification-types";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { PanelRight, Bell, UserPlus } from "lucide-react";
import type { Dispatch, JSX, RefObject, SetStateAction } from "react";
import { usePanelState } from "./hooks/usePanelState";
import { useRoomState } from "./hooks/useRoomState";
import { useRoomFocus } from "./hooks/useRoomFocus";
import { RoomOptionsMenu } from "./RoomOptionsMenu";
import { ChatRunSwimlane } from "../run-swimlane/ChatRunSwimlane";
import { useRoomActions } from "./hooks/useRoomActions";
import { SpaceHeadLead } from "./SpaceHeadLead";

type MobileInboxButtonProps = {
  notificationCount: number;
  unreadCap: number;
  onOpenNotifications: () => void;
};
export function MobileInboxButton({
  notificationCount,
  unreadCap,
  onOpenNotifications,
}: MobileInboxButtonProps) {
  return (
    <Button
      size="icon"
      variant="ghost"
      className="mobile-head-bell hidden max-[960px]:inline-flex"
      aria-label="Open notifications"
      onClick={onOpenNotifications}
    >
      <Bell size={15} />
      {notificationCount > 0 && (
        <span className="ri-badge mention mobile-bell-badge">
          {formatBadgeCount(notificationCount, unreadCap)}
        </span>
      )}
    </Button>
  );
}
type AsideToggleButtonProps = {
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null;
  panels: ReturnType<typeof usePanelState>;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  roomFocus: ReturnType<typeof useRoomFocus>;
  closeArtifact: () => void;
  hasCustomRightDrawer: boolean;
};
export function AsideToggleButton({
  activeArtifact,
  panels,
  setShareMessage,
  roomFocus,
  closeArtifact,
  hasCustomRightDrawer,
}: AsideToggleButtonProps) {
  const { asideOpen, setAsideOpen, setMobileAsideOpen } = roomFocus;

  const { setCitationTarget, setProofTarget, setThreadRoot, artifactDrawerRef } = panels;

  return (
    <Button
      size="icon"
      className="aside-toggle-btn"
      variant={asideOpen && !hasCustomRightDrawer ? "secondary" : "ghost"}
      title={asideOpen && !hasCustomRightDrawer ? "Hide details" : "Show details"}
      aria-label="Toggle room details"
      onClick={() => {
        if (window.innerWidth <= 960) {
          setMobileAsideOpen((o) => !o);
        } else if (hasCustomRightDrawer) {
          const showAside = () => {
            closeArtifact();
            setProofTarget(null);
            setCitationTarget(null);
            setShareMessage(null);
            setThreadRoot(null);
            setAsideOpen(true);
          };
          if (activeArtifact && artifactDrawerRef.current) artifactDrawerRef.current.ifDiscardable(showAside);
          else showAside();
        } else {
          setAsideOpen((o) => !o);
        }
      }}
    >
      <PanelRight size={15} />
    </Button>
  );
}
type RoomHeaderProps = {
  spaceId: string;
  me: string;
  roomUnread: RoomUnread | undefined;
  hasUnreadOtherRooms: boolean;
  notificationCount: number;
  unreadCap: number;
  onOpenMobileNav: (() => void) | undefined;
  onOpenNotifications: (() => void) | undefined;
  onMarkRoomUnread: ((spaceId: string, messageId?: string) => void) | undefined;
  onToggleRoomMute: ((spaceId: string, muted: boolean) => void) | undefined;
  onOpenTask: (taskId: string) => void;
  manualUnreadRef: RefObject<boolean>;
  room: ReturnType<typeof useRoomState>;
  loadingSpace: boolean;
  panels: ReturnType<typeof usePanelState>;
  activeArtifact: {
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null;
  setShareMessage: Dispatch<SetStateAction<Message | null>>;
  closeArtifact: () => void;
  roomFocus: {
    mobileAsideOpen: boolean;
    setMobileAsideOpen: Dispatch<SetStateAction<boolean>>;
    asideOpen: boolean;
    setAsideOpen: Dispatch<SetStateAction<boolean>>;
  };
  mainStreams: StreamDraft[];
  roomActions: ReturnType<typeof useRoomActions>;
  kindIcon: JSX.Element;
  hasCustomRightDrawer: boolean;
};
export function RoomHeader({
  spaceId,
  me,
  roomUnread,
  hasUnreadOtherRooms,
  notificationCount,
  unreadCap,
  onOpenMobileNav,
  onOpenNotifications,
  onMarkRoomUnread,
  onToggleRoomMute,
  onOpenTask,
  manualUnreadRef,
  room,
  loadingSpace,
  panels,
  activeArtifact,
  setShareMessage,
  closeArtifact,
  roomFocus,
  mainStreams,
  roomActions,
  kindIcon,
  hasCustomRightDrawer,
}: RoomHeaderProps) {
  const { handleCancelTask, closed, roomLifecycle } = roomActions;

  const { messages, files, approvals, tasks, space, freshTasksOf } = room;
  const { setLineageReq, renaming, setRenaming, setInviteOpen } = panels;

  return (
    <header className="space-head head">
      <SpaceHeadLead
        roomUnread={roomUnread}
        hasUnreadOtherRooms={hasUnreadOtherRooms}
        onOpenMobileNav={onOpenMobileNav}
        space={space}
        loadingSpace={loadingSpace}
        renaming={renaming}
        setRenaming={setRenaming}
        roomLifecycle={roomLifecycle}
        kindIcon={kindIcon}
      />

      <div className="space-head-acts">
        {onOpenNotifications && (
          <MobileInboxButton
            notificationCount={notificationCount}
            unreadCap={unreadCap}
            onOpenNotifications={onOpenNotifications}
          />
        )}
        {space?.kind === "private" && !closed && (
          <Button
            size="sm"
            variant="outline"
            className="space-invite-btn max-[640px]:w-[30px] max-[640px]:h-[30px] max-[640px]:px-0"
            aria-label="Invite"
            title="Invite people"
            onClick={() => setInviteOpen(true)}
          >
            <UserPlus size={13} />
            <span className="max-[640px]:hidden">Invite</span>
          </Button>
        )}
        <ChatRunSwimlane
          key={spaceId}
          me={me}
          tasks={tasks}
          tasksFresh={freshTasksOf === spaceId}
          messages={messages}
          streams={mainStreams}
          approvals={approvals}
          files={files}
          onOpenTask={onOpenTask}
          onCancelTask={(tid) => void handleCancelTask(tid)}
          onLineage={(tid) => setLineageReq({ taskId: tid })}
        />
        {space && (
          <RoomOptionsMenu
            roomUnread={roomUnread}
            onMarkRoomUnread={onMarkRoomUnread}
            onToggleRoomMute={onToggleRoomMute}
            space={space}
            manualUnreadRef={manualUnreadRef}
            setRenaming={setRenaming}
            closed={closed}
            roomLifecycle={roomLifecycle}
          />
        )}
        <AsideToggleButton
          activeArtifact={activeArtifact}
          panels={panels}
          setShareMessage={setShareMessage}
          roomFocus={roomFocus}
          closeArtifact={closeArtifact}
          hasCustomRightDrawer={hasCustomRightDrawer}
        />
      </div>
    </header>
  );
}
