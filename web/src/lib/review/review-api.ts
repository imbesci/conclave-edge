import type { ArtifactComment, Artifact, ThinkingLevel, DiffResult, Message } from "@/lib/api";
import { enc, req } from "../http/request";
import type {
  ReviewAnchor,
  DocumentBlock,
  TrackedChange,
  ArtifactReview,
  ReviewRole,
  SourceDocumentCandidate,
  AudienceMode,
  AddressDecision,
  SendResult,
} from "@/lib/review/review-types";

const artUrl = (spaceId: string, artifactId: string, tail: string) =>
  `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}${tail}`;

export const reviewApi = {
  listComments: (spaceId: string, artifactId: string) =>
    req<ArtifactComment[]>("GET", artUrl(spaceId, artifactId, "/comments")),
  addComment: (
    spaceId: string,
    artifactId: string,
    payload: { body: string; anchor?: ReviewAnchor; reply_to?: string | null },
  ) =>
    req<ArtifactComment>("POST", artUrl(spaceId, artifactId, "/comments"), {
      body: payload.body,
      anchor: payload.anchor ?? {},
      ...(payload.reply_to ? { reply_to: payload.reply_to } : {}),
    }),
  editComment: (spaceId: string, artifactId: string, commentId: string, body: string) =>
    req<ArtifactComment>("PATCH", artUrl(spaceId, artifactId, `/comments/${enc(commentId)}`), { body }),
  setCommentStatus: (spaceId: string, artifactId: string, commentId: string, status: "open" | "resolved") =>
    req<ArtifactComment>("PATCH", artUrl(spaceId, artifactId, `/comments/${enc(commentId)}`), { status }),
  deleteComment: (spaceId: string, artifactId: string, commentId: string) =>
    req<{ ok: boolean }>("DELETE", artUrl(spaceId, artifactId, `/comments/${enc(commentId)}`)),
  blocks: (spaceId: string, artifactId: string) =>
    req<{ blocks: DocumentBlock[]; partial: boolean }>("GET", artUrl(spaceId, artifactId, "/blocks")),
  trackedChanges: (spaceId: string, artifactId: string) =>
    req<{ changes: TrackedChange[] }>("GET", artUrl(spaceId, artifactId, "/tracked-changes")),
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
      artUrl(spaceId, artifactId, "/tracked-changes/settle"),
      payload,
    ),
  listReviews: (spaceId: string, artifactId: string) =>
    req<ArtifactReview[]>("GET", artUrl(spaceId, artifactId, "/reviews")),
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
  ) => req<ArtifactReview>("POST", artUrl(spaceId, artifactId, "/reviews"), payload),
  cancelReview: (spaceId: string, reviewId: string) =>
    req<ArtifactReview>("POST", `/api/spaces/${enc(spaceId)}/reviews/${enc(reviewId)}/cancel`, {}),
  reapplyReview: (spaceId: string, reviewId: string) =>
    req<ArtifactReview>("POST", `/api/spaces/${enc(spaceId)}/reviews/${enc(reviewId)}/reapply`, {}),
  sourceDocuments: (spaceId: string, artifactId: string) =>
    req<SourceDocumentCandidate[]>("GET", artUrl(spaceId, artifactId, "/source-documents")),
  saveDirectEdit: (
    spaceId: string,
    artifactId: string,
    payload: { content: string; title?: string; note?: string; overwrite?: boolean },
  ) => req<Artifact>("POST", artUrl(spaceId, artifactId, "/edits"), payload),
  compareDraft: (spaceId: string, artifactId: string, content: string) =>
    req<DiffResult>("POST", artUrl(spaceId, artifactId, "/compare"), { content }),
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
  ) => req<SendResult>("POST", `/api/spaces/${enc(spaceId)}/send`, { ...payload, can_ask: true }),
  getMessage: (spaceId: string, messageId: string) =>
    req<Message>("GET", `/api/spaces/${enc(spaceId)}/messages/${enc(messageId)}`),
};
