import { useShellState } from "./hooks/useShellState";
import type { SpaceViewHandle } from "@/components/space/room/room-types";
import { SpaceView } from "@/components/space/room/SpaceView";
import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import { type Space, type Person, invalidateSpaceCache } from "@/lib/api";
import { FeaturesProvider } from "@/lib/account/feature-flags";
import type { AppRoute } from "@/lib/navigation/route-types";
import { SpaceContext } from "@/lib/rooms/space-context";
import type { RefObject } from "react";
import { useSpaceList } from "./hooks/useSpaceList";

type SpaceRoute = Extract<AppRoute, { view: "space" }>;
type SpaceScreenProps = {
  route: SpaceRoute;
  openMobileNav: () => void;
  spaces: Space[];
  me: Person;
  spaceContext: { spaceId: string; me: string };
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  showArchived: boolean;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  spaceList: ReturnType<typeof useSpaceList>;
  handleOpenTask: (tid: string) => void;
  shellState: ReturnType<typeof useShellState>;
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  handleInboxApprovalsChanged: () => void;
};
export function SpaceScreen({
  route,
  openMobileNav,
  spaces,
  me,
  spaceContext,
  navigate,
  showArchived,
  refreshSpaces,
  spaceList,
  handleOpenTask,
  shellState,
  spaceViewRef,
  handleInboxApprovalsChanged,
}: SpaceScreenProps) {
  const { unread, hasUnreadRooms, activeSpaceFeatures, pendingPrompt, setPendingPrompt, modelsCatalog } =
    shellState;

  const { handleAuthExpired, handleRoomsChanged, handleSelectSpace } = spaceList;

  return (
    <FeaturesProvider features={activeSpaceFeatures}>
      <SpaceContext value={spaceContext}>
        <SpaceView
          key={me.principal_id}
          ref={spaceViewRef}
          spaceId={route.spaceId}
          initialArtifactId={route.artifactId}
          initialArtifactPage={route.artifactPage}
          initialArtifactHighlight={route.artifactHighlight}
          initialArtifactCommentId={route.artifactCommentId}
          initialArtifactReviewId={route.artifactReviewId}
          focusMessageId={route.messageId}
          focusNoteId={route.noteId}
          pendingPrompt={pendingPrompt}
          onConsumedPrompt={() => setPendingPrompt(null)}
          me={me.principal_id}
          allSpaces={spaces}
          modelsCatalog={modelsCatalog}
          roomUnread={unread.unreadBySpace[route.spaceId]}
          hasUnreadOtherRooms={hasUnreadRooms}
          notificationCount={unread.notificationCount}
          unreadCap={unread.cap}
          onOpenMobileNav={openMobileNav}
          onOpenNotifications={() => navigate({ view: "notifications", tab: "list" })}
          onMarkRoomRead={unread.markRoomRead}
          onMarkRoomUnread={unread.markRoomUnread}
          onToggleRoomMute={unread.toggleRoomMute}
          onMarkThreadRead={unread.markThreadRead}
          onRefreshSpaces={handleRoomsChanged}
          onApprovalsChanged={handleInboxApprovalsChanged}
          onSelectSpace={handleSelectSpace}
          onArtifactRouteChange={(aid, page, highlight, opts) =>
            navigate(
              {
                view: "space",
                spaceId: route.spaceId,
                artifactId: aid,
                artifactPage: page ?? undefined,
                artifactHighlight: highlight ?? undefined,
              },
              false,
              opts,
            )
          }
          onClearFocusMessage={() => {
            if (route.view === "space" && route.messageId) {
              navigate({ view: "space", spaceId: route.spaceId }, true);
            }
          }}
          onOpenTask={handleOpenTask}
          onLeftSpace={() => {
            const fallback = spaces.find((s) => s.member && !s.archived_at && s.space_id !== route.spaceId);
            if (fallback) navigate({ view: "space", spaceId: fallback.space_id });
            else navigate({ view: "inbox" });
          }}
          onAuthExpired={handleAuthExpired}
          onSpaceMissing={() => {
            const missingId = route.spaceId;
            invalidateSpaceCache(missingId);
            closeEvidencePanel();
            void refreshSpaces(showArchived).then((updated) => {
              const list = updated ?? spaces;
              const stillMember = list.some((s) => s.space_id === missingId && s.member);
              if (stillMember) return;
              const fallback = list.find((s) => s.member && !s.archived_at && s.space_id !== missingId);
              if (fallback) navigate({ view: "space", spaceId: fallback.space_id }, true);
              else navigate({ view: "inbox" }, true);
            });
          }}
        />
      </SpaceContext>
    </FeaturesProvider>
  );
}
