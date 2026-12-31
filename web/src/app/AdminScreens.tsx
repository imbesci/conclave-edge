import type { AdminTab } from "@/lib/navigation/route-types";
import { SpaceContext } from "@/lib/rooms/space-context";
import type { AppScreensProps } from "./app-screen-props";
import { AdminView, NewRoomView, TaskDetailView } from "./lazy-screens";

export function AdminScreens({
  route,
  spaces,
  me,
  spaceContext,
  lastSpaceIdRef,
  hasAdminRole,
  navigate,
  showArchived,
  refreshSpaces,
  handleOpenTask,
  workspaceActions,
}: AppScreensProps) {
  const { handleInboxApprovalsChanged } = workspaceActions;
  return (
    <>
      {route.view === "admin" && hasAdminRole && (
        <AdminView
          me={me}
          spaces={spaces}
          initialTab={route.tab}
          onTabChange={(t: AdminTab) => navigate({ view: "admin", tab: t }, true, { confirmed: true })}
          onSpacesChanged={() => void refreshSpaces(showArchived)}
          onApprovalsChanged={handleInboxApprovalsChanged}
          onOpenTask={handleOpenTask}
        />
      )}
      {route.view === "admin" && !hasAdminRole && (
        <div className="page-view">
          <div className="page-inner">
            <div className="alert-box">None of your roles include anything here.</div>
          </div>
        </div>
      )}
      {route.view === "new-room" && (
        <NewRoomView
          me={me.principal_id}
          spaces={spaces}
          onCreated={(sid) => {
            void refreshSpaces(showArchived);
            navigate({ view: "space", spaceId: sid });
          }}
          onJoined={(sid) => {
            void refreshSpaces(showArchived);
            navigate({ view: "space", spaceId: sid });
          }}
        />
      )}
      {route.view === "task" && (
        <SpaceContext value={spaceContext}>
          <TaskDetailView
            taskId={route.taskId}
            onBack={(sid) => {
              const target = sid || lastSpaceIdRef.current;
              if (target) navigate({ view: "space", spaceId: target });
              else navigate({ view: "inbox" });
            }}
            onApprovalsChanged={handleInboxApprovalsChanged}
          />
        </SpaceContext>
      )}
    </>
  );
}
