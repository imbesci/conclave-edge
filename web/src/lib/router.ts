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
  /** The page people start on: their widgets. */
  | { view: "board"; /** One to scroll to. */ widgetId?: string; /** One somebody shared, to add. */ shareId?: string; /** A team's board instead of one's own Home. */ boardId?: string }
  | { view: "pages" }
  /** A published page. With `shareId`, somebody checks it before it is shared. */
  | { view: "page"; pageId: string; shareId?: string }
  | { view: "digest" }
  | { view: "workflows"; workflowId?: string }
  | { view: "compliance" }
  | { view: "preferences" }
  | { view: "admin"; tab: AdminTab }
  /** Where Microsoft sends people back to after they sign in to SharePoint or OneDrive. */
  | { view: "connect-files"; code?: string; state?: string; problem?: string }
  | { view: "root" };

const ADMIN_TABS = new Set<AdminTab>([
  "approvals",
  "playbooks",
  "bridges",
  "divisions",
  "roles",
  "spend",
  "connectors",
  "platform",
  "features",
  "quality",
  "runs",
  "slide-packs",
]);

function safeDecode(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

export function parseRoute(pathname: string, search = "", hash = ""): AppRoute {
  const segs = pathname.split("/").filter(Boolean).map(safeDecode);
  if (segs.length === 0) return { view: "root" };
  const head = segs[0]!;
  if (head === "spaces") {
    if (segs[1] === "new" && segs.length === 2) return { view: "new-room" };
    if (segs[1]) {
      const artifactId =
        segs[2] === "artifacts" && segs[3] ? segs[3] : undefined;
      const messageId = segs[2] === "messages" && segs[3] ? segs[3] : undefined;
      const noteId = segs[2] === "notes" && segs[3] ? segs[3] : undefined;
      let artifactPage: number | undefined;
      let artifactHighlight: string | undefined;
      let artifactCommentId: string | undefined;
      let artifactReviewId: string | undefined;
      if (artifactId && search) {
        const sp = new URLSearchParams(search);
        const rawPage = Number(sp.get("page"));
        if (Number.isInteger(rawPage) && rawPage >= 1) artifactPage = rawPage;
        const rawQ = sp.get("q")?.trim();
        if (rawQ) artifactHighlight = rawQ;
        const rawComment = sp.get("comment")?.trim();
        if (rawComment) artifactCommentId = rawComment;
        const rawReview = sp.get("review")?.trim();
        if (rawReview) artifactReviewId = rawReview;
      }
      return {
        view: "space",
        spaceId: segs[1],
        artifactId,
        artifactPage,
        artifactHighlight,
        artifactCommentId,
        artifactReviewId,
        messageId,
        noteId,
      };
    }
    return { view: "root" };
  }
  if (head === "search") {
    const hashParams = hash.startsWith("#") ? new URLSearchParams(hash.slice(1)) : new URLSearchParams();
    const queryParams = search ? new URLSearchParams(search) : new URLSearchParams();
    const initialPersonId = hashParams.get("from") || queryParams.get("from") || undefined;
    const initialSpaceId = hashParams.get("in") || queryParams.get("in") || undefined;
    const initialQuery = hashParams.get("q") || undefined;
    return { view: "search", initialQuery, initialPersonId, initialSpaceId };
  }
  if (head === "tasks" && segs[1]) return { view: "task", taskId: segs[1] };
  if (head === "inbox") return { view: "inbox", approvalId: segs[1] };
  if (head === "skills") return { view: "skills", skillId: segs[1] };
  if (head === "memories") {
    const sp = search ? new URLSearchParams(search) : new URLSearchParams();
    return { view: "memories", memoryId: segs[1], tab: sp.get("tab") || undefined };
  }
  if (head === "grids") return segs[1] ? { view: "grid", gridId: segs[1], ...(segs[2] === "review" ? { review: true } : {}) } : { view: "grids" };
  if (head === "monitors") return { view: "monitors", monitorId: segs[1] };
  if (head === "notifications") {
    const sub = segs[1];
    const tab: NotificationTab =
      sub === "settings" ? "settings" : sub === "brief" ? "brief" : "list";
    return { view: "notifications", tab, settings: tab === "settings" };
  }
  if (head === "connect" && (segs[1] === "teams")) {
    return { view: "connect-chat", provider: segs[1] };
  }
  if (head === "connect" && segs[1] === "files") {
    const q = new URLSearchParams(search);
    return {
      view: "connect-files",
      code: q.get("code") ?? undefined,
      state: q.get("state") ?? undefined,
      problem: q.get("error_description") ?? q.get("error") ?? undefined,
    };
  }
  if (head === "scenarios") return segs[1] ? { view: "scenario", scenarioId: segs[1] } : { view: "scenarios" };
  if (head === "calculators") {
    const sp = search ? new URLSearchParams(search) : new URLSearchParams();
    if (segs[1] === "new") {
      return {
        view: "calculator-builder",
        fromCalcId: sp.get("from") || undefined,
        scenarioId: sp.get("scenario") || undefined,
      };
    }
    if (segs[1] && segs[2] === "edit") {
      return { view: "calculator-builder", calcId: segs[1] };
    }
    return { view: "scenarios" };
  }
  if (head === "diagrams") return segs[1] ? { view: "diagram", diagramId: segs[1] } : { view: "diagrams" };
  if (head === "board") {
    if (segs[1] && /^tb_[A-Za-z0-9]+$/.test(segs[1])) return { view: "board", boardId: segs[1] };
    const id = /^#(wgs?_[A-Za-z0-9]+)$/.exec(hash)?.[1];
    return { view: "board", ...(id && (id.startsWith("wgs_") ? { shareId: id } : { widgetId: id })) };
  }
  if (head === "pages") return { view: "pages" };
  if (head === "a" && segs[1]) {
    return { view: "page", pageId: segs[1], shareId: new URLSearchParams(search).get("check") || undefined };
  }
  if (head === "digest") return { view: "digest" };
  if (head === "workflows") return { view: "workflows", workflowId: segs[1] };
  if (head === "compliance") return { view: "compliance" };
  if (head === "preferences") return { view: "preferences" };
  if (head === "admin") {
    const t = segs[1] as AdminTab | undefined;
    return { view: "admin", tab: t && ADMIN_TABS.has(t) ? t : "roles" };
  }
  return { view: "root" };
}

export function routePath(route: AppRoute): string {
  switch (route.view) {
    case "space":
      if (route.messageId) {
        return `/spaces/${encodeURIComponent(route.spaceId)}/messages/${encodeURIComponent(route.messageId)}`;
      }
      if (route.noteId) {
        return `/spaces/${encodeURIComponent(route.spaceId)}/notes/${encodeURIComponent(route.noteId)}`;
      }
      if (route.artifactId) {
        const base = `/spaces/${encodeURIComponent(route.spaceId)}/artifacts/${encodeURIComponent(route.artifactId)}`;
        const sp = new URLSearchParams();
        if (route.artifactPage && route.artifactPage >= 1) sp.set("page", String(route.artifactPage));
        if (route.artifactHighlight) sp.set("q", route.artifactHighlight);
        if (route.artifactCommentId) sp.set("comment", route.artifactCommentId);
        if (route.artifactReviewId) sp.set("review", route.artifactReviewId);
        const qs = sp.toString();
        return qs ? `${base}?${qs}` : base;
      }
      return `/spaces/${encodeURIComponent(route.spaceId)}`;
    case "search": {
      // Keep filters in the URL fragment so query text is never sent in HTTP URLs or logs.
      const hp = new URLSearchParams();
      if (route.initialPersonId) hp.set("from", route.initialPersonId);
      if (route.initialSpaceId) hp.set("in", route.initialSpaceId);
      const frag = hp.toString();
      return frag ? `/search#${frag}` : "/search";
    }
    case "new-room":
      return "/spaces/new";
    case "task":
      return `/tasks/${encodeURIComponent(route.taskId)}`;
    case "inbox":
      return route.approvalId
        ? `/inbox/${encodeURIComponent(route.approvalId)}`
        : "/inbox";
    case "skills":
      return route.skillId ? `/skills/${encodeURIComponent(route.skillId)}` : "/skills";
    case "memories": {
      const base = route.memoryId ? `/memories/${encodeURIComponent(route.memoryId)}` : "/memories";
      return route.tab ? `${base}?tab=${encodeURIComponent(route.tab)}` : base;
    }
    case "grids":
      return "/grids";
    case "grid":
      return `/grids/${encodeURIComponent(route.gridId)}${route.review ? "/review" : ""}`;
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
    case "connect-files":
      return "/connect/files"; // never with the code in it
    case "scenarios":
      return "/scenarios";
    case "scenario":
      return `/scenarios/${encodeURIComponent(route.scenarioId)}`;
    case "calculator-builder": {
      if (route.calcId) return `/calculators/${encodeURIComponent(route.calcId)}/edit`;
      const sp = new URLSearchParams();
      if (route.fromCalcId) sp.set("from", route.fromCalcId);
      if (route.scenarioId) sp.set("scenario", route.scenarioId);
      const qs = sp.toString();
      return qs ? `/calculators/new?${qs}` : "/calculators/new";
    }
    case "diagrams":
      return "/diagrams";
    case "diagram":
      return `/diagrams/${encodeURIComponent(route.diagramId)}`;
    case "board":
      if (route.boardId) return `/board/${encodeURIComponent(route.boardId)}`;
      return `/board${route.widgetId || route.shareId ? `#${route.shareId ?? route.widgetId}` : ""}`;
    case "pages":
      return "/pages";
    case "page":
      return `/a/${encodeURIComponent(route.pageId)}${route.shareId ? `?check=${encodeURIComponent(route.shareId)}` : ""}`;
    case "digest":
      return "/digest";
    case "workflows":
      return route.workflowId ? `/workflows/${encodeURIComponent(route.workflowId)}` : "/workflows";
    case "compliance":
      return "/compliance";
    case "preferences":
      return "/preferences";
    case "admin":
      return route.tab === "roles" ? "/admin" : `/admin/${route.tab}`;
    case "root":
      return "/";
  }
}
