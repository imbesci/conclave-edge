import type { SourceCitation, Artifact } from "@/lib/api";
import { SERVER_LABELS } from "@/lib/format/tools";

export type GroupedCitation = {
  key: string;
  server: string;
  baseRef: string;
  label: string;
  badge: string;
  artifactId?: string;
  items: SourceCitation[];
};

export function sourceLabel(src: SourceCitation, files?: Artifact[]): string {
  const srv = SERVER_LABELS[src.server] ?? src.server;
  const baseRef = src.object_ref.split("#")[0] ?? src.object_ref;
  if (src.server === "room_files") {
    const file = files?.find((f) => f.artifact_id === baseRef);
    const name = file?.title || file?.name || src.title || baseRef;
    const chunk = src.object_ref.includes("#") ? ` · §${Number(src.object_ref.split("#")[1]) + 1}` : "";
    return `${name}${chunk}`;
  }
  if (src.title && src.title.trim()) {
    return `${src.title.trim()} · ${srv}`;
  }
  return `${src.object_ref} · ${srv}`;
}

export function groupCitations(sources: SourceCitation[], files: Artifact[] = []): GroupedCitation[] {
  const fileById = new Map(files.map((f) => [f.artifact_id, f]));
  const groups = new Map<string, GroupedCitation>();
  for (const src of sources) {
    const isChunked = (src.server === "room_files" || src.server === "docs") && src.object_ref.includes("#");
    const baseRef = isChunked ? src.object_ref.split("#")[0]! : src.object_ref;
    const isFile = src.server === "room_files" || src.server === "artifacts";
    const key = `${isFile ? "file" : src.server}:${baseRef}`;
    const existing = groups.get(key);
    if (existing) {
      if (existing.items[0]!.server === "artifacts") existing.items[0] = src;
      else if (src.server !== "artifacts") existing.items.push(src);
      continue;
    }
    const srv = SERVER_LABELS[src.server] ?? src.server;
    let label = src.title?.trim() || baseRef;
    let artifactId: string | undefined;
    if (isFile) {
      const f = fileById.get(baseRef);
      label = f?.title || f?.name || src.title?.trim() || baseRef;
      artifactId = baseRef;
    } else if (src.server === "sandbox" && /^cell-/.test(baseRef)) {
      label = "Python step";
    }
    groups.set(key, {
      key,
      server: src.server,
      baseRef,
      label,
      badge: srv,
      artifactId,
      items: [src],
    });
  }
  return [...groups.values()].map((g) => ({
    ...g,
    badge: g.items.length > 1 ? `${g.items.length} sections` : g.badge,
  }));
}

export function findCitation(groups: GroupedCitation[], id: string): number {
  const exact = groups.findIndex((g) => g.baseRef === id || g.items.some((s) => s.object_ref === id));
  if (exact >= 0 || !id.includes("#")) return exact;
  const base = id.split("#")[0];
  return groups.findIndex((g) => g.baseRef === base);
}
