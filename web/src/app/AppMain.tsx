import type { SpaceViewHandle } from "@/components/space/room/room-types";
import type { Space, Person } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { RefObject } from "react";
import { AppScreens } from "./AppScreens";
import { useShellState } from "./hooks/useShellState";
import { useSpaceList } from "./hooks/useSpaceList";
import { useWorkspaceActions } from "./hooks/useWorkspaceActions";
import { SpaceScreen } from "./SpaceScreen";

type AppMainProps = {
  route: AppRoute;
  mobileNavOpen: boolean;
  openMobileNav: () => void;
  spaces: Space[];
  me: Person;
  spaceContext: { spaceId: string; me: string };
  lastSpaceIdRef: RefObject<string | null>;
  hasAdminRole: boolean;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  showArchived: boolean;
  spaceList: ReturnType<typeof useSpaceList>;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  handleOpenTask: (tid: string) => void;
  shellState: ReturnType<typeof useShellState>;
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  signInCount: number;
  handleNotificationsChanged: () => void;
  workspaceActions: ReturnType<typeof useWorkspaceActions>;
};
export function AppMain({
  route,
  mobileNavOpen,
  openMobileNav,
  spaces,
  me,
  spaceContext,
  lastSpaceIdRef,
  hasAdminRole,
  navigate,
  showArchived,
  spaceList,
  refreshSpaces,
  handleOpenTask,
  shellState,
  spaceViewRef,
  signInCount,
  handleNotificationsChanged,
  workspaceActions,
}: AppMainProps) {
  const { handleAuthExpired, handleSelectSpace } = spaceList;

  const { handleInboxApprovalsChanged } = workspaceActions;

  return (
    <main className="main-stage" inert={mobileNavOpen || undefined}>
      {route.view === "space" ? (
        <SpaceScreen
          route={route}
          openMobileNav={openMobileNav}
          spaces={spaces}
          me={me}
          spaceContext={spaceContext}
          navigate={navigate}
          showArchived={showArchived}
          refreshSpaces={refreshSpaces}
          spaceList={spaceList}
          handleOpenTask={handleOpenTask}
          shellState={shellState}
          spaceViewRef={spaceViewRef}
          handleInboxApprovalsChanged={handleInboxApprovalsChanged}
        />
      ) : (
        <AppScreens
          route={route}
          spaces={spaces}
          me={me}
          spaceContext={spaceContext}
          lastSpaceIdRef={lastSpaceIdRef}
          hasAdminRole={hasAdminRole}
          navigate={navigate}
          showArchived={showArchived}
          refreshSpaces={refreshSpaces}
          handleAuthExpired={handleAuthExpired}
          handleSelectSpace={handleSelectSpace}
          handleOpenTask={handleOpenTask}
          shellState={shellState}
          signInCount={signInCount}
          handleNotificationsChanged={handleNotificationsChanged}
          workspaceActions={workspaceActions}
        />
      )}
    </main>
  );
}
