import type { AppScreensProps } from "./app-screen-props";
import {
  BoardPage,
  PagesView,
  PageView,
  DigestView,
  WorkflowsView,
  ComplianceView,
  PreferencesView,
} from "./lazy-screens";

export function PageScreens({
  route,
  spaces,
  me,
  navigate,
  showArchived,
  refreshSpaces,
  shellState,
  handleNotificationsChanged,
  workspaceActions,
}: AppScreensProps) {
  const { unread, modelsCatalog } = shellState;
  const { handleInboxApprovalsChanged, handleAskAgent, handleAskInNewChat } = workspaceActions;
  return (
    <>
      {route.view === "board" && (
        <BoardPage
          me={me}
          spaces={spaces}
          navigate={navigate}
          onAsk={handleAskInNewChat}
          liveVersion={unread.liveVersion}
          onNotificationsRead={handleNotificationsChanged}
          widgetId={route.widgetId}
          shareId={route.shareId}
          boardId={route.boardId}
        />
      )}
      {route.view === "pages" && <PagesView navigate={navigate} />}
      {route.view === "page" && (
        <PageView
          key={`${me.principal_id}:${route.pageId}:${route.shareId ?? ""}`}
          pageId={route.pageId}
          shareId={route.shareId}
          navigate={navigate}
          onApprovalsChanged={handleInboxApprovalsChanged}
        />
      )}
      {route.view === "digest" && (
        <DigestView
          me={me}
          onAskAgent={handleAskAgent}
          onOpenWorkflows={() => navigate({ view: "workflows" })}
        />
      )}
      {route.view === "workflows" && (
        <WorkflowsView
          me={me}
          spaces={spaces}
          focusWorkflowId={route.workflowId}
          onOpenSpace={(sid) => {
            void refreshSpaces(showArchived);
            navigate({ view: "space", spaceId: sid });
          }}
        />
      )}
      {route.view === "compliance" && <ComplianceView me={me} />}
      {route.view === "preferences" && (
        <PreferencesView
          me={me}
          modelsCatalog={modelsCatalog}
          onOpenNotifications={() => navigate({ view: "notifications", tab: "settings", settings: true })}
        />
      )}
    </>
  );
}
