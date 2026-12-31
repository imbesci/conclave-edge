import type { AdminTab, AppRoute, NotificationTab } from "@/lib/navigation/route-types";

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

function parseLaterRoutes(search: string, hash: string, segs: string[], head: string): AppRoute {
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
  if (head === "grids")
    return segs[1]
      ? { view: "grid", gridId: segs[1], ...(segs[2] === "review" ? { review: true } : {}) }
      : { view: "grids" };
  if (head === "monitors") return { view: "monitors", monitorId: segs[1] };
  if (head === "notifications") {
    const sub = segs[1];
    const tab: NotificationTab = sub === "settings" ? "settings" : sub === "brief" ? "brief" : "list";
    return { view: "notifications", tab, settings: tab === "settings" };
  }
  if (head === "connect" && segs[1] === "teams") {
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
  if (head === "scenarios")
    return segs[1] ? { view: "scenario", scenarioId: segs[1] } : { view: "scenarios" };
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

export function parseRoute(pathname: string, search = "", hash = ""): AppRoute {
  const segs = pathname.split("/").filter(Boolean).map(safeDecode);
  if (segs.length === 0) return { view: "root" };
  const head = segs[0]!;
  if (head === "spaces") {
    if (segs[1] === "new" && segs.length === 2) return { view: "new-room" };
    if (segs[1]) {
      const artifactId = segs[2] === "artifacts" && segs[3] ? segs[3] : undefined;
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
  return parseLaterRoutes(search, hash, segs, head);
}
