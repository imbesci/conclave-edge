import { lazy } from "react";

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
