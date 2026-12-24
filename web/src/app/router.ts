export type AdminTab =
  | "approvals"
  | "playbooks"
  | "bridges"
  | "divisions"
  | "platform";

export type AppRoute =
  | { view: "space"; spaceId: string; artifactId?: string }
  | { view: "new-room" }
  | { view: "task"; taskId: string }
  | { view: "inbox" }
  | { view: "skills" }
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
      return { view: "space", spaceId: segs[1], artifactId };
    }
    return { view: "root" };
  }
  if (head === "tasks" && segs[1]) return { view: "task", taskId: segs[1] };
  if (head === "inbox") return { view: "inbox" };
  if (head === "skills") return { view: "skills" };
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
    case "compliance":
      return "/compliance";
    case "admin":
      return route.tab === "approvals" ? "/admin" : `/admin/${route.tab}`;
    case "root":
      return "/";
  }
}
