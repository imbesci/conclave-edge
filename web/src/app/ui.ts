import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import type { Artifact, Person, SourceCitation } from "./api";

const AVATAR_CLASSES = [
  "av-violet",
  "av-emerald",
  "av-amber",
  "av-blue",
  "av-rose",
];

const SERVER_LABELS: Record<string, string> = {
  store1: "Store 1",
  docs: "Docs",
  room_files: "Room file",
  memory: "Pinned memory",
  crm: "Store 3",
  sandbox: "Sandbox",
  artifacts: "Artifact",
  actions: "Actions",
};

export function formatBytes(n?: number | null): string {
  if (n === undefined || n === null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export const nameOf = (people: Person[], id: string) =>
  people.find((p) => p.principal_id === id)?.display_name ?? id;

const TOOL_FRIENDLY_NAMES: Record<string, string> = {
  "actions.email_send": "Email Send",
  "store1.search": "Search Warehouse Records",
  "store1.get": "Read Warehouse Record",
  "store1.aggregate": "Aggregate Warehouse Records",
  "store1.export": "Export Warehouse Data",
  "docs.search": "Search Research Library",
  "docs.read": "Read Research Document",
  "docs.export": "Export Research Documents",
  "room_files.search": "Search Room Files",
  "room_files.read": "Read Room File",
  "skills.load": "Load Conclave Skill",
  "crm.search": "Search Client Notes",
  "crm.get": "Read Client Note",
  "sandbox.acquire": "Start Sandbox",
  "sandbox.load_data": "Load Data into Sandbox",
  "sandbox.exec": "Run Sandbox Command",
  "sandbox.python": "Run Python Analysis",
  "sandbox.export": "Export Sandbox File",
  "sandbox.write_file": "Write Sandbox File",
  "sandbox.read_file": "Read Sandbox File",
  "sandbox.list_files": "List Sandbox Files",
  "sandbox.snapshot": "Snapshot Sandbox Workspace",
  "sandbox.office_inspect": "Inspect Office Document",
  "sandbox.office_export_html": "Extract Office Content",
  "sandbox.office_create": "Create Office Document",
  "sandbox.office_mutate": "Edit Office Document",
  "sandbox.render_deliverable": "Generate Office Deliverable",
  "sandbox.release": "Release Sandbox",
  "artifacts.read": "Read Artifact",
  "artifacts.create": "Create Artifact",
  "artifacts.revise": "Revise Artifact",
};

export function humanToolName(tool?: string | null): string {
  const t = (tool || "").trim();
  if (!t) return "Tool";
  if (TOOL_FRIENDLY_NAMES[t]) return TOOL_FRIENDLY_NAMES[t]!;
  if (t.startsWith("delegate.")) {
    const role = t.slice("delegate.".length);
    return `Delegate to ${role ? role[0]!.toUpperCase() + role.slice(1) : "Specialist"}`;
  }
  const leaf = t.includes(".") ? t.slice(t.indexOf(".") + 1) : t;
  return leaf
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

/** Turn internal approval action text (including legacy "Run actions.email_send") into plain business wording. */
export function formatApprovalAction(
  action?: string | null,
  tool?: string | null,
): string {
  const rawAction = (action || "").trim();
  const rawTool = (tool || "").trim();
  const effectiveTool =
    rawTool ||
    (/^Run\s+([a-z0-9_]+\.[a-z0-9_]+)$/i.exec(rawAction)?.[1] ?? "");
  if (effectiveTool === "actions.email_send") {
    return 'Run tool "Email Send"';
  }
  if (effectiveTool) {
    if (!rawAction || /^Run\s+[a-z0-9_]+\.[a-z0-9_]+$/i.test(rawAction) || rawAction === effectiveTool) {
      return `Run tool "${humanToolName(effectiveTool)}"`;
    }
  }
  return rawAction || (effectiveTool ? `Run tool "${humanToolName(effectiveTool)}"` : "Approve action");
}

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

/** Group chunked citations (e.g. art_...#0..#7 or doc-...#0..#2) by parent document so 1 file shows as 1 clean chip. */
export function groupCitations(
  sources: SourceCitation[],
  files: Artifact[] = [],
): GroupedCitation[] {
  const fileById = new Map(files.map((f) => [f.artifact_id, f]));
  const groups = new Map<string, GroupedCitation>();
  for (const src of sources) {
    const isChunked =
      (src.server === "room_files" || src.server === "docs") &&
      src.object_ref.includes("#");
    const baseRef = isChunked ? src.object_ref.split("#")[0]! : src.object_ref;
    const key = `${src.server}:${baseRef}`;
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(src);
      continue;
    }
    const srv = SERVER_LABELS[src.server] ?? src.server;
    let label = src.title?.trim() || baseRef;
    let artifactId: string | undefined;
    if (src.server === "room_files") {
      const f = fileById.get(baseRef);
      label = f?.title || f?.name || src.title?.trim() || baseRef;
      artifactId = baseRef;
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
    badge:
      g.items.length > 1
        ? `${g.items.length} sections`
        : g.badge,
  }));
}

export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function dateTime(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  try {
    return d.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return d.toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    });
  }
}

@Component({
  selector: "conclave-avatar",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { "[class]": "hostClass()", "aria-hidden": "true" },
  template: `{{ letters() }}`,
})
export class AvatarComponent {
  readonly pid = input.required<string>();
  readonly name = input<string>();
  protected readonly letters = computed(() => initials(this.name() ?? this.pid()));
  protected readonly hostClass = computed(() => {
    const n =
      [...this.pid()].reduce((a, c, i) => (a * 31 + c.charCodeAt(0) * (i + 1)) % 9973, 7) %
      AVATAR_CLASSES.length;
    return `av ${AVATAR_CLASSES[n]!}`;
  });
}

export type IconName =
  | "lock"
  | "user"
  | "shield"
  | "spark"
  | "mail"
  | "check"
  | "term"
  | "inbox"
  | "spin"
  | "circle"
  | "paperclip"
  | "file"
  | "upload"
  | "sun"
  | "moon"
  | "search"
  | "plus"
  | "pin"
  | "compare"
  | "wand"
  | "chart"
  | "code"
  | "expand"
  | "shrink"
  | "comment"
  | "edit"
  | "save"
  | "table"
  | "refresh"
  | "archive"
  | "x"
  | "menu"
  | "chevron-down"
  | "info";

@Component({
  selector: "conclave-icon",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: "display: inline-flex; flex: none; align-items: center; justify-content: center" },
  template: `
    <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24" fill="none" [attr.stroke]="color()"
      stroke-linecap="round" stroke-linejoin="round"
      [attr.stroke-width]="name() === 'check' || name() === 'spin' ? 2.25 : 1.85" aria-hidden="true">
      @switch (name()) {
        @case ("lock") { <svg:rect x="5" y="11" width="14" height="10" rx="2" /><svg:path d="M8 11V7a4 4 0 0 1 8 0v4" /> }
        @case ("user") { <svg:circle cx="12" cy="8" r="4" /><svg:path d="M4 21c1-4 4-6 8-6s7 2 8 6" /> }
        @case ("shield") { <svg:path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /> }
        @case ("spark") { <svg:path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" /> }
        @case ("mail") { <svg:rect x="3" y="5" width="18" height="14" rx="2" /><svg:path d="M3 7l9 6 9-6" /> }
        @case ("check") { <svg:path d="M5 12l5 5L20 7" /> }
        @case ("term") { <svg:path d="M4 17l6-5-6-5M12 19h8" /> }
        @case ("inbox") { <svg:polyline points="22 12 16 12 14 15 10 15 8 12 2 12" /><svg:path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /> }
        @case ("spin") { <svg:circle cx="12" cy="12" r="8" stroke-dasharray="30 20" /> }
        @case ("circle") { <svg:circle cx="12" cy="12" r="8" /> }
        @case ("paperclip") { <svg:path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /> }
        @case ("file") { <svg:path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><svg:polyline points="14 2 14 8 20 8" /> }
        @case ("upload") { <svg:path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><svg:polyline points="17 8 12 3 7 8" /><svg:line x1="12" y1="3" x2="12" y2="15" /> }
        @case ("sun") { <svg:circle cx="12" cy="12" r="4" /><svg:path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /> }
        @case ("moon") { <svg:path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /> }
        @case ("search") { <svg:circle cx="11" cy="11" r="7" /><svg:path d="m21 21-4.3-4.3" /> }
        @case ("plus") { <svg:path d="M12 5v14M5 12h14" /> }
        @case ("pin") { <svg:path d="M12 17v5" /><svg:path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /> }
        @case ("compare") { <svg:circle cx="18" cy="18" r="3" /><svg:circle cx="6" cy="6" r="3" /><svg:path d="M13 6h3a2 2 0 0 1 2 2v7" /><svg:path d="M11 18H8a2 2 0 0 1-2-2V9" /> }
        @case ("wand") { <svg:path d="m15 4-1 1 4 4 1-1a2.83 2.83 0 1 0-4-4Z" /><svg:path d="m13 6-8.5 8.5a2.12 2.12 0 1 0 3 3L16 9" /><svg:path d="M5 4v4M3 6h4" /> }
        @case ("chart") { <svg:path d="M3 3v18h18" /><svg:rect x="7" y="10" width="3" height="7" rx="0.5" /><svg:rect x="12" y="6" width="3" height="11" rx="0.5" /><svg:rect x="17" y="13" width="3" height="4" rx="0.5" /> }
        @case ("code") { <svg:polyline points="16 18 22 12 16 6" /><svg:polyline points="8 6 2 12 8 18" /> }
        @case ("expand") { <svg:polyline points="15 3 21 3 21 9" /><svg:polyline points="9 21 3 21 3 15" /><svg:line x1="21" y1="3" x2="14" y2="10" /><svg:line x1="3" y1="21" x2="10" y2="14" /> }
        @case ("shrink") { <svg:polyline points="4 14 10 14 10 20" /><svg:polyline points="20 10 14 10 14 4" /><svg:line x1="14" y1="10" x2="21" y2="3" /><svg:line x1="3" y1="21" x2="10" y2="14" /> }
        @case ("comment") { <svg:path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /> }
        @case ("edit") { <svg:path d="M12 20h9" /><svg:path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" /> }
        @case ("save") { <svg:path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><svg:polyline points="17 21 17 13 7 13 7 21" /><svg:polyline points="7 3 7 8 15 8" /> }
        @case ("table") { <svg:rect x="3" y="3" width="18" height="18" rx="2" /><svg:path d="M3 9h18M3 15h18M9 3v18" /> }
        @case ("refresh") { <svg:path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" /><svg:polyline points="21 3 21 8 16 8" /> }
        @case ("archive") { <svg:rect x="2" y="4" width="20" height="5" rx="1" /><svg:path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9" /><svg:path d="M10 13h4" /> }
        @case ("x") { <svg:path d="M18 6 6 18M6 6l12 12" /> }
        @case ("menu") { <svg:line x1="4" y1="6" x2="20" y2="6" /><svg:line x1="4" y1="12" x2="20" y2="12" /><svg:line x1="4" y1="18" x2="20" y2="18" /> }
        @case ("chevron-down") { <svg:polyline points="6 9 12 15 18 9" /> }
        @case ("info") { <svg:circle cx="12" cy="12" r="9" /><svg:line x1="12" y1="16" x2="12" y2="12" /><svg:line x1="12" y1="8" x2="12.01" y2="8" /> }
      }
    </svg>
  `,
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly color = input("currentColor");
  readonly size = input(14);
}
