import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

import type { Artifact, Person, SourceCitation } from "./api";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** True when a key was pressed in a text field that has something typed in it: Escape must not throw that away. */
export function typingInField(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return target.value.trim() !== "";
  if (target instanceof HTMLInputElement) {
    return !["checkbox", "radio", "button", "submit", "range"].includes(target.type) && target.value.trim() !== "";
  }
  return target instanceof HTMLElement && target.isContentEditable && (target.textContent ?? "").trim() !== "";
}

/** A figure as it was stored, without the noise of binary fractions (0.1 + 0.2). */
export function exactNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) return Math.abs(value) >= 1000 ? value.toLocaleString("en-US") : String(value);
  return value.toLocaleString("en-US", { maximumSignificantDigits: 12 });
}

/** A record's field name in words: `as_of` is "As of". */
export function fieldLabel(key: string): string {
  const words = key.replace(/_/g, " ").trim();
  return /^(?:pnl|oas|dv01|ltv|cds|ebitda|isin|cusip|fx)$/i.test(words) ? words.toUpperCase().replace("PNL", "P&L") : words.charAt(0).toUpperCase() + words.slice(1);
}

export function rawFieldValue(value: unknown): string {
  if (typeof value === "number") return exactNumber(value);
  return typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "—");
}

export const AVATAR_CLASSES = [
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
  grids: "Review grid",
  conclave: "Conclave",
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

export function avatarClassFor(pid: string): string {
  const n =
    [...pid].reduce((a, c, i) => (a * 31 + c.charCodeAt(0) * (i + 1)) % 9973, 7) %
    AVATAR_CLASSES.length;
  return `av ${AVATAR_CLASSES[n]!}`;
}

export const nameOf = (people: Person[], id: string): string =>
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
  "grids.list": "List Review Grids",
  "grids.read": "Read Review Grid",
  "conclave.find_work": "Search Your Rooms",
  "conclave.needs_me": "Check What Needs You",
  "conclave.start_session": "Start a Session",
  "conclave.copy_to_room": "Copy to Another Room",
  "conclave.create_grid": "Set up a Review Grid",
  "conclave.post_to_room": "Post to Another Room",
  "conclave.save_draft": "Save a Draft",
  "widgets.list": "Look at Your Home",
  "widgets.add": "Add a Widget to Home",
  "widgets.update": "Change a Widget",
  "conclave.confirm": "Ask for a Confirmation",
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
  "sandbox.office_preview_slides": "Preview PowerPoint Slides",
  "sandbox.office_export_html": "Extract Office Content",
  "sandbox.office_create": "Create Office Document",
  "sandbox.office_mutate": "Edit Office Document",
  "sandbox.render_deliverable": "Generate Office Deliverable",
  "sandbox.reset": "Start Fresh Python Session",
  "sandbox.release": "Release Sandbox",
  "artifacts.read": "Read Artifact",
  "artifacts.create": "Create Artifact",
  "artifacts.revise": "Revise Artifact",
  "questions.ask": "Ask a Question",
};

export function humanToolName(tool?: string | null): string {
  const t = (tool || "").trim();
  if (!t) return "Tool";
  if (TOOL_FRIENDLY_NAMES[t]) return TOOL_FRIENDLY_NAMES[t]!;
  if (t.endsWith(".*")) {
    const srv = t.slice(0, -2);
    const label = SERVER_LABELS[srv] ?? srv;
    return `All ${label} tools`;
  }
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

const STAGE_WORDS: Record<string, string> = {
  requester: "The person who asked",
  peer: "Another room member",
  space_member: "A room member",
  division_admin: "Division admin",
  compliance: "Compliance",
};

/** Who decides one step of an approval, in plain words. */
export function stageWords(stage: { role: string; role_name?: string; division_id?: string }, roleName?: string): string {
  const who = stage.role === "access_role" ? stage.role_name || roleName || "Chosen role" : STAGE_WORDS[stage.role] ?? stage.role;
  return stage.division_id && stage.division_id !== "*" ? `${who} (${stage.division_id})` : who;
}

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
    if (
      !rawAction ||
      /^Run\s+[a-z0-9_]+\.[a-z0-9_]+$/i.test(rawAction) ||
      rawAction === effectiveTool
    ) {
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
    // A file attached to the prompt and the passages read from it are one source.
    const isFile = src.server === "room_files" || src.server === "artifacts";
    const key = `${isFile ? "file" : src.server}:${baseRef}`;
    const existing = groups.get(key);
    if (existing) {
      // A passage opens at the exact place, so it replaces the plain link to the whole file.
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

/** Where the source an answer names by id, such as `art_1#0` or `art_1`, stands in the list; -1 when it isn't there. */
export function findCitation(groups: GroupedCitation[], id: string): number {
  const exact = groups.findIndex((g) => g.baseRef === id || g.items.some((s) => s.object_ref === id));
  if (exact >= 0 || !id.includes("#")) return exact;
  const base = id.split("#")[0];
  return groups.findIndex((g) => g.baseRef === base);
}

export function time(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** "Dec 25, 9:00 AM", with the year only when it is not this one, and the zone only when one is asked for. */
export function dateTime(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  const opts: Intl.DateTimeFormatOptions = {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  };
  try {
    return d.toLocaleString([], timeZone ? { ...opts, timeZone, timeZoneName: "short" } : opts);
  } catch {
    return d.toLocaleString([], opts);
  }
}

export function toolCategory(tool?: string | null): "data" | "docs" | "sandbox" | "action" | "skill" | "delegate" | "artifact" {
  const t = (tool || "").toLowerCase();
  if (t.startsWith("store1.") || t.startsWith("crm.")) return "data";
  if (t.startsWith("docs.") || t.startsWith("room_files.")) return "docs";
  if (t.startsWith("sandbox.")) return "sandbox";
  if (t.startsWith("actions.")) return "action";
  if (t.startsWith("skills.")) return "skill";
  if (t.startsWith("delegate.")) return "delegate";
  return "artifact";
}

/** An answer as one line of plain words, for previews: no Markdown marks, no source ids. */
export function preview(text: string, max = 240): string {
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[[a-z]+-[\w:.-]+\]/gi, "")
    // Source ids the system made up, and passages: `art_0f3c…`, `doc-1#2`.
    .replace(/\s*`(?:[a-z]{1,4}_[0-9a-f]{8,}|[\w:.-]*#\d)[\w#,;:.\s–-]*`/g, "")
    .replace(/\s*[([][\s,;]*[)\]]/g, "")
    .replace(/\n\s*([-*+]|\d+\.)\s+/g, "; ")
    .replace(/^\s*(#{1,6}|[-*+]|>|\d+\.)\s+/gm, "")
    .replace(/([:.!?])\s*;/g, "$1")
    .replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, " ")
    .replace(/[*_`]{1,3}(?=\S)|(?<=\S)[*_`]{1,3}/g, (m) => (m.includes("_") ? m : ""))
    .replace(/\|/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max).trimEnd()}…` : plain;
}

/** Who saved something, without the agent's internal role: "Agent (lead)" → "Agent". */
export const plainAuthor = (name: string) => name.replace(/^Agent \(.*\)$/, "Agent");
