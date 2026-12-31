import { MatrixLoader } from "../affectui/thinking-state/MatrixLoader";
import type { Space } from "@/lib/api";
import { formatBadgeCount } from "@/lib/notifications/notifications-api";
import { type RoomUnread } from "@/lib/notifications/notification-types";
import { cn } from "@/lib/utils";
import { Archive, BellOff, Hash, Pencil } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

type SpaceSessionItemProps = {
  space: Space;
  active: boolean;
  unread: boolean;
  room: RoomUnread | undefined;
  cap: number;
  onOpen: () => void;
  onHover: () => void;
  onHoverEnd: () => void;
  onRename: ((name: string) => void) | undefined;
  onArchive: (() => void) | undefined;
  working: boolean;
  needsYou: boolean;
  setDraft: Dispatch<SetStateAction<string | null>>;
};

function SpaceSessionItem({
  space,
  active,
  unread,
  room,
  cap,
  onOpen,
  onHover,
  onHoverEnd,
  onRename,
  onArchive,
  working,
  needsYou,
  setDraft,
}: SpaceSessionItemProps) {
  return (
    <div
      className={cn("session-item", active && "is-active")}
      onMouseEnter={onHover}
      onMouseLeave={onHoverEnd}
    >
      <button
        type="button"
        className={cn("ri", active && "on", !active && unread && "is-unread", room?.muted && "is-muted")}
        aria-current={active ? "page" : undefined}
        title={space.name}
        onClick={onOpen}
      >
        {(working || needsYou || space.kind === "division") && (
          <span className="ri-slot">
            {working ? (
              <span aria-label="Working" className="inline-flex items-center justify-center">
                <MatrixLoader size={12} active />
              </span>
            ) : needsYou ? (
              <span className="nav-needs-you" title="Waiting for you" aria-label="Waiting for you" />
            ) : (
              <Hash size={13} />
            )}
          </span>
        )}
        <span className="ri-lbl">{space.name}</span>
        {(!active || space.kind !== "personal") && (
          <RoomBadges room={room} cap={cap} personal={space.kind === "personal"} />
        )}
      </button>
      {onRename && onArchive && (
        <div className="session-hover-acts">
          <button
            type="button"
            className="icon-tiny"
            title="Rename"
            aria-label={`Rename ${space.name}`}
            onClick={() => setDraft(space.name)}
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="icon-tiny"
            title="Archive session"
            aria-label="Archive session"
            onClick={onArchive}
          >
            <Archive size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

export function SpaceRow({
  space,
  active,
  unread,
  room,
  cap,
  onOpen,
  onHover,
  onHoverEnd,
  onRename,
  onArchive,
}: {
  space: Space;
  active: boolean;
  unread: boolean;
  room?: RoomUnread;
  cap: number;
  onOpen: () => void;
  onHover: () => void;
  onHoverEnd: () => void;
  onRename?: (name: string) => void;
  onArchive?: () => void;
}) {
  const working = space.activity_state === "working";
  const needsYou = space.activity_state === "needs_input";
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft !== null) onRename?.(draft);
    setDraft(null);
  };
  if (draft !== null) {
    return (
      <form
        className="session-item"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          autoFocus
          className="nav-filter"
          aria-label={`Rename ${space.name}`}
          value={draft}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setDraft(null);
          }}
        />
      </form>
    );
  }
  return (
    <SpaceSessionItem
      space={space}
      active={active}
      unread={unread}
      room={room}
      cap={cap}
      onOpen={onOpen}
      onHover={onHover}
      onHoverEnd={onHoverEnd}
      onRename={onRename}
      onArchive={onArchive}
      working={working}
      needsYou={needsYou}
      setDraft={setDraft}
    />
  );
}
function RoomBadges({ room, cap, personal }: { room?: RoomUnread; cap: number; personal: boolean }) {
  if (!room) return null;
  const showUnread = !room.muted && room.unread > 0;
  const showDot = !room.muted && ((personal && showUnread) || (!showUnread && room.marked_unread));
  const showMentions = room.mentions > 0;
  if (!room.muted && !showUnread && !showDot && !showMentions) return null;
  return (
    <span className="ri-badges">
      {room.muted && <BellOff size={11} className="text-muted-foreground shrink-0" aria-label="Muted" />}
      {showMentions && (
        <span className="ri-badge mention" aria-label={`${room.mentions} unread mentions`}>
          @{formatBadgeCount(room.mentions, cap)}
        </span>
      )}
      {showDot && <span className="unread-dot" aria-label="Unread update" />}
      {showUnread && !personal && (
        <span className="ri-badge" aria-label={`${room.unread} unread messages`}>
          {formatBadgeCount(room.unread, cap)}
        </span>
      )}
    </span>
  );
}
