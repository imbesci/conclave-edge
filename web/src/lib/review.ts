/** Co-review API client, typed anchors, version matching, and people-vs-agent routing helpers. */

import {
  req,
  type Artifact,
  type ArtifactComment,
  type ChartSpec,
  type DiffResult,
  type Message,
  type Person,
  type ThinkingLevel,
} from "./api";
import { findQuote } from "./quote";

export type ReviewRole = "lead" | "analyst" | "researcher" | "reviewer";
export type AudienceMode = "people" | "agent";

export type ParagraphAnchor = {
  kind: "paragraph";
  ref: string;
  quote?: string;
  start?: number;
  end?: number;
};
export type CellAnchor = {
  kind: "cell";
  sheet?: string;
  range: string;
  quote?: string;
};
export type PageAnchor = {
  kind: "page";
  page: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  quote?: string;
};
export type SlideAnchor = {
  kind: "slide";
  slide: number;
  shape?: string;
  quote?: string;
};
export type ChartAnchor = {
  kind: "chart";
  series?: string;
  point?: string | number;
  quote?: string;
};
export type TextAnchor = {
  kind: "text";
  quote: string;
  start?: number;
  end?: number;
};
export type ElementAnchor = {
  kind: "element";
  path: string;
  quote?: string;
};
export type FileAnchor = {
  kind: "file";
  quote?: string;
};

export type LegacyAnchor = {
  kind?: undefined;
  ref?: string;
  page?: number;
  quote?: string;
  [k: string]: any;
};

export type ReviewAnchor =
  | ParagraphAnchor
  | CellAnchor
  | PageAnchor
  | SlideAnchor
  | ChartAnchor
  | TextAnchor
  | ElementAnchor
  | FileAnchor
  | LegacyAnchor;

export type DocumentBlock = {
  ref: string;
  text: string;
  place: string;
};

export type TrackedChange = {
  id: string;
  kind: "insert" | "delete" | "replace" | "format";
  place: string;
  author: string;
  date: string;
  before: string;
  after: string;
  lead: string;
  trail: string;
};

export type ReviewChange = {
  comment_id: string;
  status: "applied" | "refused";
  place: string;
  before: string;
  after: string;
  reason: string;
};

export type ArtifactReview = {
  review_id: string;
  space_id: string;
  series_id: string;
  artifact_id: string;
  requested_by: string;
  requested_by_name?: string;
  role: ReviewRole;
  instruction: string;
  comment_ids: string[];
  status: "running" | "ready" | "applying" | "done" | "unchanged" | "stale" | "failed" | "cancelled";
  changes: ReviewChange[];
  not_done: { comment_id: string; reason: string }[];
  new_artifact_id: string | null;
  version?: number | null;
  new_version?: number | null;
  error: string | null;
  cancelled?: boolean;
  outcome?: string;
  created_at: string;
  updated_at: string;
};

export type SourceDocumentCandidate = {
  artifact_id: string;
  series_id: string;
  version: number;
  name: string;
  title: string;
  render_mode: string;
};

export type AddressDecision = {
  to: AudienceMode;
  role: ReviewRole | null;
  mentions: string[];
  hidden_from?: { principal_id: string; display_name: string }[];
  attachment_notice?: string;
};

export type SendResult =
  | {
      to: "people";
      role: null;
      mentions: string[];
      message: Message;
    }
  | {
      to: "agent";
      role: ReviewRole;
      mentions: string[];
      run: { task_id: string; workflow_id: string; epoch: number };
    };

export function formatAnchorLabel(anchor?: Record<string, any> | null): string {
  if (!anchor) return "";
  const kind = anchor.kind;
  if (kind === "cell") {
    return anchor.sheet ? `${anchor.sheet}!${anchor.range}` : String(anchor.range || "");
  }
  if (kind === "page") {
    return anchor.w ? `Page ${anchor.page} (region)` : `Page ${anchor.page}`;
  }
  if (kind === "slide") {
    return anchor.shape ? `Slide ${anchor.slide} · ${anchor.shape}` : `Slide ${anchor.slide}`;
  }
  if (kind === "chart") {
    return [anchor.series, anchor.point].filter((v) => v !== undefined && v !== null && v !== "").join(", ");
  }
  if (kind === "paragraph") {
    const ref = String(anchor.ref || "");
    const t = /^t(\d+)r(\d+)c(\d+)p(\d+)$/.exec(ref);
    if (t) return `Table · Row ${Number(t[2]) + 1}, Col ${Number(t[3]) + 1}`;
    const p = /^p(\d+)$/.exec(ref);
    if (p) return `Paragraph ${Number(p[1]) + 1}`;
    return "Paragraph";
  }
  if (kind === "text") {
    return "Selection";
  }
  if (kind === "element") {
    return "Element";
  }
  if (kind === "file") {
    return "Whole document";
  }
  if (anchor.ref) return String(anchor.ref);
  if (anchor.page) return `Page ${anchor.page}`;
  return "";
}

/** Check whether a comment written on an earlier version still matches text in the version being viewed. */
export function commentMatchesCurrentVersion(
  comment: ArtifactComment,
  opts: {
    currentArtifactId: string;
    mode: string;
    textContent?: string;
    blocks?: DocumentBlock[];
    chartSpec?: ChartSpec;
  },
): "exact" | "matched" | "earlier" {
  if (comment.artifact_id === opts.currentArtifactId) return "exact";
  const a = comment.anchor || {};
  const quote = typeof a.quote === "string" ? a.quote.trim() : "";
  if (a.kind === "file" || (!a.kind && !a.ref && !quote)) return "matched";
  if (opts.mode === "chart" && opts.chartSpec && a.kind === "chart") {
    const hasSeries = !a.series || opts.chartSpec.series.some((s) => s.label === a.series || s.key === a.series);
    const xKey = opts.chartSpec.xKey || "label";
    const hasPoint =
      a.point === undefined ||
      a.point === null ||
      opts.chartSpec.data.some((row) => String(row[xKey] ?? "") === String(a.point));
    return hasSeries && hasPoint ? "matched" : "earlier";
  }
  if (opts.blocks && opts.blocks.length > 0) {
    if (a.kind === "cell" && a.range) {
      const targetRef = a.sheet ? `${a.sheet}!${String(a.range).split(":")[0]}` : String(a.range).split(":")[0];
      const cell = opts.blocks.find((b) => b.ref.toUpperCase() === targetRef.toUpperCase());
      if (!quote) return cell ? "matched" : "earlier";
      if (cell && findQuote(cell.text, quote)) return "matched";
      return "earlier";
    }
    if (quote) {
      return opts.blocks.some((b) => findQuote(b.text, quote)) ? "matched" : "earlier";
    }
    if (a.kind === "paragraph" && a.ref) {
      return opts.blocks.some((b) => b.ref === a.ref) ? "matched" : "earlier";
    }
  }
  if (opts.textContent) {
    if (quote) {
      return findQuote(opts.textContent, quote) ? "matched" : "earlier";
    }
  }
  return "earlier";
}

// ---------------------------------------------------------------- audience / mention helpers
const AGENT_WORDS: Record<string, ReviewRole> = {
  agent: "lead",
  agents: "lead",
  assistant: "lead",
  lead: "lead",
  analyst: "analyst",
  researcher: "researcher",
  reviewer: "reviewer",
};

const CODE_STRIP_RE = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;

/** Mirror core's `decide_audience` locally so the composer shows who will answer before sending. */
export function previewAudience(
  text: string,
  selectedTo: AudienceMode,
  selectedRole: ReviewRole,
  spaceKind: "personal" | "private" | "division" | undefined,
  people: Person[],
): { to: AudienceMode; role: ReviewRole | null; triggeredByMention: boolean; mentions: string[] } {
  const names = new Map<string, string>();
  for (const p of people) {
    if (p.principal_id) names.set(p.principal_id.toLowerCase(), p.principal_id);
    if (p.display_name?.trim()) names.set(p.display_name.trim().toLowerCase(), p.principal_id);
  }
  const stripped = text.replace(CODE_STRIP_RE, " ");
  const words = Array.from(new Set([...names.keys(), ...Object.keys(AGENT_WORDS)])).sort(
    (a, b) => b.length - a.length,
  );
  const mentions: string[] = [];
  let calledRole: ReviewRole | null = null;
  if (words.length > 0) {
    const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    const re = new RegExp(`(?<![\\w.+@/-])@(${escaped})(?![\\w@]|[.+@-]\\w)`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(stripped)) !== null) {
      const w = m[1]!.toLowerCase();
      const pid = names.get(w);
      if (pid) {
        if (!mentions.includes(pid)) mentions.push(pid);
      } else if (!calledRole && w in AGENT_WORDS) {
        calledRole = AGENT_WORDS[w]!;
      }
    }
  }
  const effectiveTo: AudienceMode =
    spaceKind === "personal" || calledRole !== null ? "agent" : selectedTo;
  if (effectiveTo === "people") {
    return { to: "people", role: null, triggeredByMention: false, mentions };
  }
  const role: ReviewRole =
    calledRole && (selectedRole === "lead" || selectedTo === "people")
      ? calledRole
      : selectedRole || "lead";
  return {
    to: "agent",
    role,
    triggeredByMention: selectedTo === "people" && calledRole !== null && spaceKind !== "personal",
    mentions,
  };
}

export function loadRoomAudience(
  me: string,
  spaceId: string,
  spaceKind: "personal" | "private" | "division" | undefined,
  memberCount: number,
): AudienceMode {
  if (spaceKind === "personal") return "agent";
  try {
    const saved = localStorage.getItem(`conclave.audience.${me}.${spaceId}`);
    if (saved === "people" || saved === "agent") return saved;
  } catch {
    /* ignore */
  }
  return memberCount > 1 ? "people" : "agent";
}

export function saveRoomAudience(me: string, spaceId: string, mode: AudienceMode): void {
  try {
    localStorage.setItem(`conclave.audience.${me}.${spaceId}`, mode);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------- API calls
const enc = encodeURIComponent;

export const reviewApi = {
  listComments: (spaceId: string, artifactId: string) =>
    req<ArtifactComment[]>("GET", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments`),

  addComment: (
    spaceId: string,
    artifactId: string,
    payload: { body: string; anchor?: ReviewAnchor; reply_to?: string | null },
  ) =>
    req<ArtifactComment>(
      "POST",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments`,
      {
        body: payload.body,
        anchor: payload.anchor ?? {},
        ...(payload.reply_to ? { reply_to: payload.reply_to } : {}),
      },
    ),

  editComment: (spaceId: string, artifactId: string, commentId: string, body: string) =>
    req<ArtifactComment>(
      "PATCH",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments/${enc(commentId)}`,
      { body },
    ),

  setCommentStatus: (
    spaceId: string,
    artifactId: string,
    commentId: string,
    status: "open" | "resolved",
  ) =>
    req<ArtifactComment>(
      "PATCH",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments/${enc(commentId)}`,
      { status },
    ),

  deleteComment: (spaceId: string, artifactId: string, commentId: string) =>
    req<{ ok: boolean }>(
      "DELETE",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments/${enc(commentId)}`,
    ),

  blocks: (spaceId: string, artifactId: string) =>
    req<{ blocks: DocumentBlock[]; partial: boolean }>(
      "GET",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/blocks`,
    ),

  trackedChanges: (spaceId: string, artifactId: string) =>
    req<{ changes: TrackedChange[] }>(
      "GET",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/tracked-changes`,
    ),

  settleTrackedChanges: (
    spaceId: string,
    artifactId: string,
    payload: {
      decisions?: Record<string, "accept" | "reject">;
      all?: "accept" | "reject";
      remove_comments?: boolean;
      note?: string;
      only_if_latest?: boolean;
    },
  ) =>
    req<{ artifact: Artifact; counts: { accepted: number; rejected: number; left: number } }>(
      "POST",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/tracked-changes/settle`,
      payload,
    ),

  listReviews: (spaceId: string, artifactId: string) =>
    req<ArtifactReview[]>("GET", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/reviews`),

  getReview: (spaceId: string, reviewId: string) =>
    req<ArtifactReview>("GET", `/api/spaces/${enc(spaceId)}/reviews/${enc(reviewId)}`),

  applyComments: (
    spaceId: string,
    artifactId: string,
    payload: {
      comment_ids: string[];
      comments_on?: string;
      instruction?: string;
      role?: ReviewRole;
      model_id?: string | null;
      thinking_level?: ThinkingLevel | null;
    },
  ) =>
    req<ArtifactReview>(
      "POST",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/reviews`,
      payload,
    ),

  cancelReview: (spaceId: string, reviewId: string) =>
    req<ArtifactReview>("POST", `/api/spaces/${enc(spaceId)}/reviews/${enc(reviewId)}/cancel`, {}),

  reapplyReview: (spaceId: string, reviewId: string) =>
    req<ArtifactReview>("POST", `/api/spaces/${enc(spaceId)}/reviews/${enc(reviewId)}/reapply`, {}),

  sourceDocuments: (spaceId: string, artifactId: string) =>
    req<SourceDocumentCandidate[]>(
      "GET",
      `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/source-documents`,
    ),

  saveDirectEdit: (
    spaceId: string,
    artifactId: string,
    payload: { content: string; title?: string; note?: string; overwrite?: boolean },
  ) =>
    req<Artifact>("POST", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/edits`, payload),

  compareDraft: (spaceId: string, artifactId: string, content: string) =>
    req<DiffResult>("POST", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/compare`, {
      content,
    }),

  address: (
    spaceId: string,
    payload: {
      text?: string;
      to: AudienceMode;
      role?: ReviewRole | null;
      thread_root_id?: string | null;
      artifact_ids?: string[];
    },
  ) => req<AddressDecision>("POST", `/api/spaces/${enc(spaceId)}/address`, payload),

  sendMessage: (
    spaceId: string,
    payload: {
      text: string;
      to: AudienceMode;
      role?: ReviewRole | null;
      thread_root_id?: string | null;
      artifact_ids?: string[];
      model_id?: string | null;
      thinking_level?: ThinkingLevel | null;
      check_answer?: boolean;
    },
  ) => req<SendResult>("POST", `/api/spaces/${enc(spaceId)}/send`, payload),

  getMessage: (spaceId: string, messageId: string) =>
    req<Message>("GET", `/api/spaces/${enc(spaceId)}/messages/${enc(messageId)}`),
};
