export type AdminTab =
  | "approvals"
  | "playbooks"
  | "bridges"
  | "divisions"
  | "platform";

export type AppRoute =
  | { view: "space"; spaceId: string; artifactId?: string; messageId?: string }
  | { view: "new-room" }
  | { view: "task"; taskId: string }
  | { view: "inbox" }
  | { view: "skills" }
  | { view: "grids" }
  | { view: "grid"; gridId: string }
  | { view: "monitors"; monitorId?: string }
  | { view: "notifications"; settings?: boolean }
  | { view: "scenarios" }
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
  if (head === "inbox") return { view: "inbox" };
  if (head === "skills") return { view: "skills" };
  if (head === "grids") return segs[1] ? { view: "grid", gridId: segs[1] } : { view: "grids" };
  if (head === "monitors") return { view: "monitors", monitorId: segs[1] };
  if (head === "notifications") return { view: "notifications", settings: segs[1] === "settings" };
  if (head === "scenarios") return segs[1] ? { view: "scenario", scenarioId: segs[1] } : { view: "scenarios" };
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
      return "/inbox";
    case "skills":
      return "/skills";
    case "grids":
      return "/grids";
    case "grid":
      return `/grids/${encodeURIComponent(route.gridId)}`;
    case "monitors":
      return route.monitorId ? `/monitors/${encodeURIComponent(route.monitorId)}` : "/monitors";
    case "notifications":
      return route.settings ? "/notifications/settings" : "/notifications";
    case "scenarios":
      return "/scenarios";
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
