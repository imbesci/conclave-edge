export type AdminTab =
  | "approvals"
  | "playbooks"
  | "bridges"
  | "divisions"
  | "roles"
  | "spend"
  | "connectors"
  | "platform"
  | "features"
  | "quality"
  | "runs"
  | "slide-packs";

export type NotificationTab = "list" | "brief" | "settings";

export type AppRoute =
  | {
      view: "space";
      spaceId: string;
      artifactId?: string;
      artifactPage?: number;
      artifactHighlight?: string;
      artifactCommentId?: string;
      artifactReviewId?: string;
      messageId?: string;
      noteId?: string;
    }
  | {
      view: "search";
      initialQuery?: string;
      initialPersonId?: string;
      initialSpaceId?: string;
    }
  | { view: "new-room" }
  | { view: "task"; taskId: string }
  | { view: "inbox"; approvalId?: string }
  | { view: "skills"; skillId?: string }
  | { view: "memories"; tab?: string; memoryId?: string }
  | { view: "grids" }
  | { view: "grid"; gridId: string; review?: boolean }
  | { view: "monitors"; monitorId?: string }
  | { view: "notifications"; tab?: NotificationTab; settings?: boolean }
  | { view: "connect-chat"; provider: "teams" }
  | { view: "scenarios" }
  | { view: "scenario"; scenarioId: string }
  | { view: "calculator-builder"; calcId?: string; scenarioId?: string; fromCalcId?: string }
  | { view: "diagrams" }
  | { view: "diagram"; diagramId: string }
  | { view: "board"; widgetId?: string; shareId?: string; boardId?: string }
  | { view: "pages" }
  | { view: "page"; pageId: string; shareId?: string }
  | { view: "digest" }
  | { view: "workflows"; workflowId?: string }
  | { view: "compliance" }
  | { view: "preferences" }
  | { view: "admin"; tab: AdminTab }
  | { view: "connect-files"; code?: string; state?: string; problem?: string }
  | { view: "root" };
