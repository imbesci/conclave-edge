import type { AppRoute } from "@/lib/navigation/route-types";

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
      return route.approvalId ? `/inbox/${encodeURIComponent(route.approvalId)}` : "/inbox";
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
      return "/connect/files";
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
