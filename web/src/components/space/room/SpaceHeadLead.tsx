import { RoomKindIcon } from "./RoomKindIcon";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { SpaceDetail } from "@/lib/api";
import type { RoomUnread } from "@/lib/notifications/notification-types";
import { BellOff, Check, Menu as MenuIcon, ShieldCheck } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { useRoomLifecycle } from "./hooks/useRoomLifecycle";

type SpaceHeadLeadProps = {
  roomUnread: RoomUnread | undefined;
  hasUnreadOtherRooms: boolean;
  onOpenMobileNav: (() => void) | undefined;
  space: SpaceDetail | undefined;
  loadingSpace: boolean;
  renaming: boolean;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  roomLifecycle: ReturnType<typeof useRoomLifecycle>;
};
export function SpaceHeadLead({
  roomUnread,
  hasUnreadOtherRooms,
  onOpenMobileNav,
  space,
  loadingSpace,
  renaming,
  setRenaming,
  roomLifecycle,
}: SpaceHeadLeadProps) {
  const { renameDraft, setRenameDraft, savePersonalRename } = roomLifecycle;

  return (
    <div className="space-head-lead">
      {onOpenMobileNav && (
        <Button
          size="icon"
          variant="ghost"
          className="mobile-menu-btn hidden max-[960px]:inline-flex"
          aria-label="Open navigation"
          onClick={onOpenMobileNav}
        >
          <MenuIcon size={17} />
          {hasUnreadOtherRooms && (
            <>
              <span className="mobile-menu-dot" aria-hidden="true" />
              <span className="sr-only">Unread chats</span>
            </>
          )}
        </Button>
      )}
      {space?.kind !== "personal" && (
        <span className="space-kind-ico">
          <RoomKindIcon kind={space?.kind} />
        </span>
      )}
      {renaming && space ? (
        <form
          onSubmit={(e) => void savePersonalRename(e)}
          style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}
        >
          <input
            autoFocus
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
            onBlur={() => setRenaming(false)}
            style={{
              flex: 1,
              minWidth: 0,
              width: "100%",
              height: 28,
              borderRadius: 6,
              border: "1px solid var(--ring)",
              background: "var(--card)",
              color: "var(--text)",
              padding: "0 8px",
              fontSize: 14,
              fontWeight: 600,
            }}
          />
          <Button
            type="submit"
            size="sm"
            variant="accent"
            aria-label="Save name"
            onMouseDown={(e) => e.preventDefault()}
          >
            <Check size={12} />
          </Button>
        </form>
      ) : (
        <h1 className="space-title truncate" title={space?.name}>
          {space?.name ?? (loadingSpace ? "Loading…" : "Space")}
        </h1>
      )}

      {space?.label_mode === "strict" && (
        <span
          className="space-restricted-badge"
          title="Information here may only flow to people cleared for all of it"
        >
          <Badge variant="outline" className="max-[640px]:px-1.5 max-[640px]:py-0.5">
            <ShieldCheck size={11} className="hidden max-[640px]:inline" aria-hidden="true" />
            <span className="max-[640px]:hidden">Restricted</span>
            <span className="sr-only min-[641px]:hidden">Restricted</span>
          </Badge>
        </span>
      )}
      {roomUnread?.muted && <BellOff size={13} className="space-muted" aria-label="Muted" />}
    </div>
  );
}
