import type { AppScreensProps } from "./app-screen-props";
import {
  MonitorsView,
  NotificationsView,
  ConnectChatView,
  ConnectFilesView,
  ScenariosView,
  ScenarioView,
  CalculatorBuilderView,
  DiagramsView,
  DiagramView,
} from "./lazy-screens";

export function ToolScreens({
  route,
  spaces,
  me,
  navigate,
  shellState,
  handleNotificationsChanged,
  workspaceActions,
}: AppScreensProps) {
  const { unread } = shellState;
  const { handleInboxApprovalsChanged } = workspaceActions;
  return (
    <>
      {route.view === "monitors" && (
        <MonitorsView
          monitorId={route.monitorId}
          me={me}
          spaces={spaces}
          navigate={navigate}
          onNotificationsChanged={handleNotificationsChanged}
        />
      )}
      {route.view === "notifications" && (
        <NotificationsView
          tab={route.tab}
          settings={route.settings}
          liveVersion={unread.liveVersion}
          unreadCount={unread.notificationCount}
          cap={unread.cap}
          onChanged={handleNotificationsChanged}
          me={me}
          spaces={spaces}
          navigate={navigate}
        />
      )}
      {route.view === "connect-chat" && (
        <ConnectChatView provider={route.provider} me={me} navigate={navigate} />
      )}
      {route.view === "connect-files" && (
        <ConnectFilesView code={route.code} state={route.state} problem={route.problem} navigate={navigate} />
      )}
      {route.view === "scenarios" && (
        <ScenariosView
          me={me}
          spaces={spaces}
          navigate={navigate}
          onApprovalsChanged={handleInboxApprovalsChanged}
        />
      )}
      {route.view === "scenario" && (
        <ScenarioView scenarioId={route.scenarioId} me={me} spaces={spaces} navigate={navigate} />
      )}
      {route.view === "calculator-builder" && (
        <CalculatorBuilderView
          calcId={route.calcId}
          scenarioId={route.scenarioId}
          fromCalcId={route.fromCalcId}
          me={me}
          spaces={spaces}
          navigate={navigate}
        />
      )}
      {route.view === "diagrams" && <DiagramsView me={me} spaces={spaces} navigate={navigate} />}
      {route.view === "diagram" && (
        <DiagramView diagramId={route.diagramId} me={me} spaces={spaces} navigate={navigate} />
      )}
    </>
  );
}
