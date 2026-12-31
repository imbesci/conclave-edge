import { ListSkeleton } from "@/components/ui/Skeleton";
import { useShellState } from "./hooks/useShellState";
import { useWorkspaceActions } from "./hooks/useWorkspaceActions";
import type { Person, Space } from "@/lib/api";
import type { AdminTab, AppRoute } from "@/lib/navigation/route-types";
import { SpaceContext } from "@/lib/rooms/space-context";
import { lazy, Suspense, type RefObject } from "react";

export const AdminView = lazy(() =>
  import("../components/admin/home/AdminView").then((m) => ({ default: m.AdminView })),
);
export const ConnectFilesView = lazy(() =>
  import("../components/connections/ConnectFilesView").then((m) => ({ default: m.ConnectFilesView })),
);
export const ComplianceView = lazy(() =>
  import("../components/compliance/ComplianceView").then((m) => ({ default: m.ComplianceView })),
);
export const InboxView = lazy(() =>
  import("../components/inbox/InboxView").then((m) => ({ default: m.InboxView })),
);
export const MemoriesView = lazy(() =>
  import("../components/memories/MemoriesView").then((m) => ({ default: m.MemoriesView })),
);
export const NewRoomView = lazy(() =>
  import("../components/rooms/NewRoomView").then((m) => ({ default: m.NewRoomView })),
);
export const PreferencesView = lazy(() =>
  import("../components/preferences/PreferencesView").then((m) => ({ default: m.PreferencesView })),
);
export const DigestView = lazy(() =>
  import("../components/digest/DigestView").then((m) => ({ default: m.DigestView })),
);
export const WorkflowsView = lazy(() =>
  import("../components/workflows/WorkflowsView").then((m) => ({ default: m.WorkflowsView })),
);
export const SkillsView = lazy(() =>
  import("../components/skills/SkillsView").then((m) => ({ default: m.SkillsView })),
);
export const TaskDetailView = lazy(() =>
  import("../components/tasks/TaskDetailView").then((m) => ({ default: m.TaskDetailView })),
);
export const GridsView = lazy(() =>
  import("../components/grids/list/GridsView").then((m) => ({ default: m.GridsView })),
);
export const GridView = lazy(() =>
  import("../components/grids/grid/GridView").then((m) => ({ default: m.GridView })),
);
export const MonitorsView = lazy(() =>
  import("../components/monitors/pages/MonitorsView").then((m) => ({ default: m.MonitorsView })),
);
export const NotificationsView = lazy(() =>
  import("../components/notifications/list/NotificationsView").then((m) => ({
    default: m.NotificationsView,
  })),
);
export const ScenariosView = lazy(() =>
  import("../components/scenarios/library/ScenariosView").then((m) => ({ default: m.ScenariosView })),
);
export const ConnectChatView = lazy(() =>
  import("../components/connections/ConnectChatView").then((m) => ({ default: m.ConnectChatView })),
);
export const ScenarioView = lazy(() =>
  import("../components/scenarios/scenario/ScenarioView").then((m) => ({ default: m.ScenarioView })),
);
export const CalculatorBuilderView = lazy(() =>
  import("../components/scenarios/builder/CalculatorBuilderView").then((m) => ({
    default: m.CalculatorBuilderView,
  })),
);
export const DiagramsView = lazy(() =>
  import("../components/diagrams/list/DiagramsView").then((m) => ({ default: m.DiagramsView })),
);
export const DiagramView = lazy(() =>
  import("../components/diagrams/diagram/DiagramView").then((m) => ({ default: m.DiagramView })),
);
export const BoardPage = lazy(() =>
  import("../components/board/BoardPage").then((m) => ({ default: m.BoardPage })),
);
export const PagesView = lazy(() =>
  import("../components/pages/PagesView").then((m) => ({ default: m.PagesView })),
);
export const PageView = lazy(() =>
  import("../components/pages/PageView").then((m) => ({ default: m.PageView })),
);
export const SearchView = lazy(() =>
  import("../components/search/SearchView").then((m) => ({ default: m.SearchView })),
);
type AppSearchViewProps = {
  me: Person;
  route: { view: "search"; initialQuery?: string; initialPersonId?: string; initialSpaceId?: string };
  spaces: Space[];
  searchDraft: { q: string; opened: number };
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  handleAuthExpired: () => void;
  handleAskAgent: (prompt: string) => void;
};
export function AppSearchView({
  me,
  route,
  spaces,
  searchDraft,
  navigate,
  handleAuthExpired,
  handleAskAgent,
}: AppSearchViewProps) {
  return (
    <SearchView
      me={me}
      spaces={spaces}
      openedCount={searchDraft.opened}
      initialQuery={route.initialQuery ?? searchDraft.q}
      initialPersonId={route.initialPersonId}
      initialSpaceId={route.initialSpaceId}
      navigate={navigate}
      onAskAgent={handleAskAgent}
      onAuthExpired={handleAuthExpired}
    />
  );
}
type AppScreensProps = {
  route: AppRoute;
  spaces: Space[];
  me: Person;
  spaceContext: { spaceId: string; me: string };
  lastSpaceIdRef: RefObject<string | null>;
  hasAdminRole: boolean;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  showArchived: boolean;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  handleAuthExpired: () => void;
  handleSelectSpace: (sid: string) => void;
  handleOpenTask: (tid: string) => void;
  shellState: ReturnType<typeof useShellState>;
  signInCount: number;
  handleNotificationsChanged: () => void;
  workspaceActions: ReturnType<typeof useWorkspaceActions>;
};
export function AppScreens({
  route,
  spaces,
  me,
  spaceContext,
  lastSpaceIdRef,
  hasAdminRole,
  navigate,
  showArchived,
  refreshSpaces,
  handleAuthExpired,
  handleSelectSpace,
  handleOpenTask,
  shellState,
  signInCount,
  handleNotificationsChanged,
  workspaceActions,
}: AppScreensProps) {
  const { unread, searchDraft, setPendingPrompt, modelsCatalog } = shellState;

  const { handleInboxApprovalsChanged, handleAskAgent, handleAskInNewChat } = workspaceActions;

  return (
    <Suspense
      fallback={
        <div className="page-view">
          <div
            className={
              route.view === "inbox" || route.view === "notifications" || route.view === "digest"
                ? "page-inner is-hub"
                : route.view === "preferences"
                  ? "page-inner is-text"
                  : "page-inner"
            }
          >
            <ListSkeleton rows={4} />
          </div>
        </div>
      }
    >
      {route.view === "inbox" && (
        <SpaceContext value={spaceContext}>
          <InboxView
            focusApprovalId={route.approvalId}
            onOpenSpace={handleSelectSpace}
            onOpenTask={handleOpenTask}
            onApprovalsChanged={handleInboxApprovalsChanged}
            onNotificationsChanged={handleNotificationsChanged}
          />
        </SpaceContext>
      )}
      {route.view === "search" && (
        <AppSearchView
          key={JSON.stringify([
            me.principal_id,
            searchDraft.opened,
            route.initialQuery,
            route.initialPersonId,
            route.initialSpaceId,
          ])}
          me={me}
          route={route}
          spaces={spaces}
          searchDraft={searchDraft}
          navigate={navigate}
          handleAuthExpired={handleAuthExpired}
          handleAskAgent={handleAskAgent}
        />
      )}
      {route.view === "memories" && (
        <MemoriesView
          me={me}
          spaces={spaces}
          initialTab={route.tab}
          focusMemoryId={route.memoryId}
          navigate={navigate}
        />
      )}
      {route.view === "skills" && (
        <SkillsView
          me={me}
          spaces={spaces}
          focusSkillId={route.skillId}
          onUseSkill={(skill, sid) => {
            setPendingPrompt({ id: Date.now(), text: "", skill });
            navigate({ view: "space", spaceId: sid });
          }}
        />
      )}
      {route.view === "grids" && <GridsView me={me} spaces={spaces} navigate={navigate} />}
      {route.view === "grid" && (
        <GridView
          key={route.gridId}
          gridId={route.gridId}
          reviewing={Boolean(route.review)}
          me={me}
          spaces={spaces}
          navigate={navigate}
          signInCount={signInCount}
          onAuthExpired={handleAuthExpired}
        />
      )}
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
    </Suspense>
  );
}
