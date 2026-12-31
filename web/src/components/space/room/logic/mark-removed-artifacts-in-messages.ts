import type { Message, Artifact } from "@/lib/api";

export function markRemovedArtifactsInMessages(
  list: Message[],
  removedById: Map<string, Partial<Artifact>>,
): Message[] {
  if (removedById.size === 0) return list;
  let anyChanged = false;
  const next = list.map((m) => {
    const body = m.body;
    if (!body || typeof body !== "object") return m;
    let msgChanged = false;
    const nextBody: Record<string, unknown> = { ...body };
    if (Array.isArray(body.attachments)) {
      let attChanged = false;
      const nextAtts = body.attachments.map((att: Record<string, unknown>) => {
        if (
          att &&
          typeof att === "object" &&
          typeof att.artifact_id === "string" &&
          removedById.has(att.artifact_id) &&
          !att.removed
        ) {
          attChanged = true;
          return { ...att, removed: true };
        }
        return att;
      });
      if (attChanged) {
        nextBody.attachments = nextAtts;
        msgChanged = true;
      }
    }
    if (Array.isArray(body.artifacts)) {
      let artChanged = false;
      const nextArts = body.artifacts.map((art: unknown) => {
        const aid =
          typeof art === "string"
            ? art.trim()
            : art &&
                typeof art === "object" &&
                typeof (art as { artifact_id?: unknown }).artifact_id === "string"
              ? (art as { artifact_id: string }).artifact_id
              : "";
        const info = aid ? removedById.get(aid) : undefined;
        if (info && !(art && typeof art === "object" && (art as { removed?: boolean }).removed)) {
          artChanged = true;
          const stub = {
            artifact_id: aid,
            title: info.title || info.name || aid,
            name: info.name || info.title || aid,
            kind: info.kind || "scenario",
            render_mode: info.render_mode || info.kind || "scenario",
            version: info.version,
            removed: true,
          };
          return art && typeof art === "object" ? { ...(art as Record<string, unknown>), ...stub } : stub;
        }
        return art;
      });
      if (artChanged) {
        nextBody.artifacts = nextArts;
        msgChanged = true;
      }
    }
    if (Array.isArray(body.calculations)) {
      let calcChanged = false;
      const nextCalcs = body.calculations.map((c: Record<string, unknown>) => {
        if (
          c &&
          typeof c === "object" &&
          typeof c.scenario_id === "string" &&
          removedById.has(c.scenario_id) &&
          !c.scenario_removed
        ) {
          calcChanged = true;
          return { ...c, scenario_removed: true };
        }
        return c;
      });
      if (calcChanged) {
        nextBody.calculations = nextCalcs;
        msgChanged = true;
      }
    }
    if (!msgChanged) return m;
    anyChanged = true;
    return { ...m, body: nextBody };
  });
  return anyChanged ? next : list;
}
