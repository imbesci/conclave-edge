export type AdminTab =
  | "approvals"
  | "playbooks"
  | "bridges"
  | "divisions"
  | "platform";

export type NotificationTab = "list" | "brief" | "settings";

export type AppRoute =
  | { view: "space"; spaceId: string; artifactId?: string; messageId?: string }
  | { view: "new-room" }
  | { view: "task"; taskId: string }
  | { view: "inbox"; approvalId?: string }
  | { view: "skills" }
  | { view: "grids" }
  | { view: "grid"; gridId: string }
  | { view: "monitors"; monitorId?: string }
  | { view: "notifications"; tab?: NotificationTab; settings?: boolean }
  | { view: "connect-chat"; provider: "slack" | "teams" }
  | { view: "scenario"; scenarioId: string }
  | { view: "compliance" }
  | { view: "admin"; tab: AdminTab }
  | { view: "root" };

const ADMIN_TABS = new Set<AdminTab>([
  "approvals",
  "playbooks",
  "bridges",
  "divisions",
  "platform",
]);

function safeDecode(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

export function parseRoute(pathname: string): AppRoute {
  const segs = pathname.split("/").filter(Boolean).map(safeDecode);
  if (segs.length === 0) return { view: "root" };
  const head = segs[0]!;
  if (head === "spaces") {
    if (segs[1] === "new" && segs.length === 2) return { view: "new-room" };
    if (segs[1]) {
      const artifactId =
        segs[2] === "artifacts" && segs[3] ? segs[3] : undefined;
      const messageId = segs[2] === "messages" && segs[3] ? segs[3] : undefined;
      return { view: "space", spaceId: segs[1], artifactId, messageId };
    }
    return { view: "root" };
  }
  if (head === "tasks" && segs[1]) return { view: "task", taskId: segs[1] };
  if (head === "inbox") return { view: "inbox", approvalId: segs[1] };
  if (head === "skills") return { view: "skills" };
  if (head === "grids") return segs[1] ? { view: "grid", gridId: segs[1] } : { view: "grids" };
  if (head === "monitors") return { view: "monitors", monitorId: segs[1] };
  if (head === "notifications") {
    const sub = segs[1];
    const tab: NotificationTab =
      sub === "settings" ? "settings" : sub === "brief" ? "brief" : "list";
    return { view: "notifications", tab, settings: tab === "settings" };
  }
  if (head === "connect" && (segs[1] === "slack" || segs[1] === "teams")) {
    return { view: "connect-chat", provider: segs[1] };
  }
  if (head === "scenarios" && segs[1]) return { view: "scenario", scenarioId: segs[1] };
  if (head === "compliance") return { view: "compliance" };
  if (head === "admin") {
    const t = segs[1] as AdminTab | undefined;
    return { view: "admin", tab: t && ADMIN_TABS.has(t) ? t : "approvals" };
  }
  return { view: "root" };
}

export function routePath(route: AppRoute): string {
  switch (route.view) {
    case "space":
      if (route.messageId) {
        return `/spaces/${encodeURIComponent(route.spaceId)}/messages/${encodeURIComponent(route.messageId)}`;
      }
      return route.artifactId
        ? `/spaces/${encodeURIComponent(route.spaceId)}/artifacts/${encodeURIComponent(route.artifactId)}`
        : `/spaces/${encodeURIComponent(route.spaceId)}`;
    case "new-room":
      return "/spaces/new";
    case "task":
      return `/tasks/${encodeURIComponent(route.taskId)}`;
    case "inbox":
      return route.approvalId
        ? `/inbox/${encodeURIComponent(route.approvalId)}`
        : "/inbox";
    case "skills":
      return "/skills";
    case "grids":
      return "/grids";
    case "grid":
      return `/grids/${encodeURIComponent(route.gridId)}`;
    case "monitors":
      return route.monitorId ? `/monitors/${encodeURIComponent(route.monitorId)}` : "/monitors";
    case "notifications": {
      const tab = route.tab ?? (route.settings ? "settings" : "list");
      if (tab === "settings") return "/notifications/settings";
      if (tab === "brief") return "/notifications/brief";
      return "/notifications";
    }
    case "connect-chat":
      return `/connect/${route.provider}`;
    case "scenario":
      return `/scenarios/${encodeURIComponent(route.scenarioId)}`;
    case "compliance":
      return "/compliance";
    case "admin":
      return route.tab === "approvals" ? "/admin" : `/admin/${route.tab}`;
    case "root":
      return "/";
  }
}
