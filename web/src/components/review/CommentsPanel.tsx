import {
  Check,
  GitCompare,
  Loader2,
  MapPin,
  Pencil,
  Reply,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import type {
  Artifact,
  ArtifactComment,
  ArtifactVersion,
  ChartSpec,
  Person,
  ThreadModelPref,
} from "@/lib/api";
import {
  commentMatchesCurrentVersion,
  formatAnchorLabel,
  reviewApi,
  type ArtifactReview,
  type DocumentBlock,
  type ReviewAnchor,
  type ReviewRole,
  type SourceDocumentCandidate,
} from "@/lib/review";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

type CommentsPanelProps = {
  spaceId: string;
  me: string;
  artifact: Artifact;
  mode: string;
  versions: ArtifactVersion[];
  comments: ArtifactComment[];
  reviews: ArtifactReview[];
  people: Person[];
  textContent?: string;
  blocks?: DocumentBlock[];
  chartSpec?: ChartSpec;
  modelPref?: ThreadModelPref;
  pendingAnchor: ReviewAnchor | null;
  selectedCommentId: string | null;
  onClearPendingAnchor: () => void;
  onSelectComment: (comment: ArtifactComment) => void;
  onCommentsChanged: () => void;
  onReviewsChanged: () => void;
  onOpenVersion: (artifactId: string) => void;
  onCompareVersions?: (pair: { leftId: string; rightId: string }) => void;
};

/** Core takes at most this many comments for one new version. */
const MAX_APPLY = 25;

const APPLYABLE_MODES = new Set([
  "docx",
  "xlsx",
  "pptx",
  "markdown",
  "html",
  "svg",
  "mermaid",
  "chart",
  "text",
  "csv",
  "json",
]);

function MentionTextarea({
  value,
  onChange,
  people,
  placeholder,
  rows = 2,
  ariaLabel,
  onSubmitShortcut,
  autoFocus,
}: {
  value: string;
  onChange: (next: string) => void;
  people: Person[];
  placeholder: string;
  rows?: number;
  ariaLabel: string;
  onSubmitShortcut?: () => void;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (!value) setMention(null);
  }, [value]);

  const candidates = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return people
      .filter(
        (p) =>
          !q ||
          p.principal_id.toLowerCase().includes(q) ||
          p.display_name.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [mention, people]);

  const detect = (val: string, cursor: number) => {
    const before = val.slice(0, cursor);
    const m = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(before);
    if (!m) {
      setMention(null);
      return;
    }
    const query = m[1] ?? "";
    setMention({ start: cursor - query.length - 1, query });
    setIdx(0);
  };

  const apply = (p: Person) => {
    if (!mention) return;
    const cursor = ref.current?.selectionStart ?? value.length;
    const next = `${value.slice(0, mention.start)}@${p.principal_id} ${value.slice(cursor)}`;
    onChange(next);
    setMention(null);
    window.setTimeout(() => {
      const pos = mention.start + p.principal_id.length + 2;
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    }, 0);
  };

  return (
    <div style={{ position: "relative" }}>
      {mention && candidates.length > 0 && (
        <div className="review-mention-pop" role="listbox" aria-label="Mention a teammate">
          {candidates.map((p, i) => (
            <button
              key={p.principal_id}
              type="button"
              role="option"
              aria-selected={i === idx}
              className={cn("suggest-item", i === idx && "is-active")}
              onMouseDown={(e) => {
                e.preventDefault();
                apply(p);
              }}
            >
              <span className="suggest-lbl">@{p.principal_id}</span>
              <span className="suggest-det">{p.display_name}</span>
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={ref}
        autoFocus={autoFocus}
        rows={rows}
        className="review-textarea"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => {
          onChange(e.target.value);
          detect(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onClick={(e) =>
          detect(
            e.currentTarget.value,
            e.currentTarget.selectionStart ?? e.currentTarget.value.length,
          )
        }
        onKeyDown={(e) => {
          if (mention && candidates.length > 0) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIdx((i) => (i + 1) % candidates.length);
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setIdx((i) => (i - 1 + candidates.length) % candidates.length);
              return;
            }
            if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
              e.preventDefault();
              apply(candidates[idx] ?? candidates[0]!);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setMention(null);
              return;
            }
          }
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && onSubmitShortcut) {
            e.preventDefault();
            onSubmitShortcut();
          }
        }}
      />
    </div>
  );
}

export function CommentsPanel({
  spaceId,
  me,
  artifact,
  mode,
  versions,
  comments,
  reviews,
  people,
  textContent,
  blocks,
  chartSpec,
  modelPref,
  pendingAnchor,
  selectedCommentId,
  onClearPendingAnchor,
  onSelectComment,
  onCommentsChanged,
  onReviewsChanged,
  onOpenVersion,
  onCompareVersions,
}: CommentsPanelProps) {
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("all");
  const [draftBody, setDraftBody] = useState("");
  const [manualAnchorRef, setManualAnchorRef] = useState("");
  const [posting, setPosting] = useState(false);

  // Replies, inline edits, deletes
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [postingReply, setPostingReply] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Applying comments
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [applyOpen, setApplyOpen] = useState(false);
  const [applyInstruction, setApplyInstruction] = useState("");
  const [applyRole, setApplyRole] = useState<ReviewRole>("lead");
  const [applying, setApplying] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  // PDF source documents
  const [sourceDocs, setSourceDocs] = useState<SourceDocumentCandidate[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");

  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const resolvedComments = useMemo(
    () => comments.filter((c) => c.status === "resolved"),
    [comments],
  );
  const visibleComments = useMemo(() => {
    if (filter === "open") return openComments;
    if (filter === "resolved") return resolvedComments;
    return comments;
  }, [comments, openComments, resolvedComments, filter]);

  const versionById = useMemo(
    () => new Map(versions.map((v) => [v.artifact_id, v])),
    [versions],
  );

  // Keep checkedIds pruned to still-open comments
  useEffect(() => {
    const valid = new Set(openComments.map((c) => c.comment_id));
    setCheckedIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [openComments]);

  // For PDFs, discover source documents in the room that comments can be applied to
  useEffect(() => {
    if (mode !== "pdf") {
      setSourceDocs([]);
      setSelectedSourceId("");
      return;
    }
    let alive = true;
    void reviewApi
      .sourceDocuments(spaceId, artifact.artifact_id)
      .then((docs) => {
        if (!alive) return;
        setSourceDocs(docs);
        setSelectedSourceId((prev) =>
          docs.some((d) => d.artifact_id === prev) ? prev : (docs[0]?.artifact_id ?? ""),
        );
      })
      .catch(() => {
        if (alive) setSourceDocs([]);
      });
    return () => {
      alive = false;
    };
  }, [spaceId, artifact.artifact_id, mode]);

  const latestReview = reviews[0] ?? null;
  const activeReview = reviews.find((r) => ["running", "ready", "applying"].includes(r.status)) ?? null;
  const canApplyDirectly = APPLYABLE_MODES.has(mode);
  const canApplyToSource = mode === "pdf" && sourceDocs.length > 0;

  // Scroll selected comment into view
  useEffect(() => {
    if (!selectedCommentId) return;
    const el = document.getElementById(`review-cmt-${selectedCommentId}`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedCommentId]);

  const submitComment = async () => {
    const trimmed = draftBody.trim();
    if (!trimmed || posting) return;
    setPosting(true);
    try {
      let anchor: ReviewAnchor = pendingAnchor ?? {};
      if (!pendingAnchor && manualAnchorRef.trim()) {
        if (mode === "xlsx") {
          const raw = manualAnchorRef.trim();
          const bang = raw.lastIndexOf("!");
          if (bang > 0) {
            anchor = {
              kind: "cell",
              sheet: raw.slice(0, bang).replace(/^'|'$/g, ""),
              range: raw.slice(bang + 1).trim(),
            };
          } else {
            anchor = { ref: raw };
          }
        } else if (mode === "pdf") {
          const m = /(\d+)/.exec(manualAnchorRef.trim());
          anchor = m ? { kind: "page", page: Number(m[1]) } : { ref: manualAnchorRef.trim() };
        } else if (mode === "pptx") {
          const m = /(\d+)/.exec(manualAnchorRef.trim());
          anchor = m ? { kind: "slide", slide: Number(m[1]) } : { ref: manualAnchorRef.trim() };
        } else {
          anchor = { ref: manualAnchorRef.trim() };
        }
      }
      await reviewApi.addComment(spaceId, artifact.artifact_id, { body: trimmed, anchor });
      setDraftBody("");
      setManualAnchorRef("");
      onClearPendingAnchor();
      onCommentsChanged();
      toast.success("Comment added");
    } catch (err) {
      toast.error((err as Error).message || "Could not add comment");
    } finally {
      setPosting(false);
    }
  };

  const submitReply = async (parentId: string) => {
    const trimmed = replyDraft.trim();
    if (!trimmed || postingReply) return;
    setPostingReply(true);
    try {
      await reviewApi.addComment(spaceId, artifact.artifact_id, {
        body: trimmed,
        reply_to: parentId,
      });
      setReplyDraft("");
      setReplyTargetId(null);
      onCommentsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not add reply");
    } finally {
      setPostingReply(false);
    }
  };

  const submitEdit = async (commentId: string) => {
    const trimmed = editDraft.trim();
    if (!trimmed || savingEdit) return;
    setSavingEdit(true);
    try {
      await reviewApi.editComment(spaceId, artifact.artifact_id, commentId, trimmed);
      setEditingId(null);
      setEditDraft("");
      onCommentsChanged();
      toast.success("Comment updated");
    } catch (err) {
      toast.error((err as Error).message || "Could not update comment");
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleStatus = async (c: ArtifactComment) => {
    const next = c.status === "open" ? "resolved" : "open";
    try {
      await reviewApi.setCommentStatus(spaceId, artifact.artifact_id, c.comment_id, next);
      onCommentsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update comment");
    }
  };

  const deleteComment = async (c: ArtifactComment) => {
    if (!(await confirmDialog({ title: "Delete this comment?", body: "This cannot be undone.", confirm: "Delete", danger: true }))) return;
    try {
      await reviewApi.deleteComment(spaceId, artifact.artifact_id, c.comment_id);
      onCommentsChanged();
      toast.success("Comment deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete comment");
    }
  };

  const toggleChecked = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllOpen = () => {
    if (checkedIds.size === openComments.length) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(openComments.map((c) => c.comment_id)));
    }
  };

  const applyIds = checkedIds.size > 0 ? Array.from(checkedIds) : openComments.map((c) => c.comment_id);
  const applyCount = Math.min(applyIds.length, MAX_APPLY);

  const startApply = async () => {
    const ids = applyIds;
    if (ids.length === 0 || applying) return;
    const targetArtifactId = mode === "pdf" ? selectedSourceId : artifact.artifact_id;
    if (!targetArtifactId) return;
    setApplying(true);
    setApplyError(null);
    try {
      await reviewApi.applyComments(spaceId, targetArtifactId, {
        comment_ids: ids.slice(0, MAX_APPLY),
        comments_on: mode === "pdf" ? artifact.artifact_id : undefined,
        instruction: applyInstruction.trim(),
        role: applyRole,
        model_id: modelPref?.modelId,
        thinking_level: modelPref?.thinkingLevel,
      });
      setApplyOpen(false);
      setApplyInstruction("");
      setCheckedIds(new Set(checkedIds.size > 0 ? ids.slice(MAX_APPLY) : []));
      onReviewsChanged();
      if (ids.length > MAX_APPLY) {
        toast.warning(`Applying the first ${MAX_APPLY} of ${ids.length} comments. Apply again for the rest.`);
      } else {
        toast.success("Applying comments as a new version…");
      }
      if (mode === "pdf" && targetArtifactId !== artifact.artifact_id) {
        onOpenVersion(targetArtifactId);
      }
    } catch (err) {
      const msg = (err as Error).message || "Could not start applying comments";
      setApplyError(msg);
      toast.error(msg);
    } finally {
      setApplying(false);
    }
  };

  const cancelReview = async (reviewId: string) => {
    if (cancellingId === reviewId) return;
    setCancellingId(reviewId);
    try {
      const res = await reviewApi.cancelReview(spaceId, reviewId);
      onReviewsChanged();
      if (res.status === "done") {
        onCommentsChanged();
        toast.info(res.outcome || `The new version (v${res.new_version ?? ""}) had already been saved.`);
      } else if (res.status === "cancelled") {
        toast.success(res.outcome || "Stopped before a new version was saved.");
      } else {
        toast.info(res.outcome || `Already finished (${res.status}).`);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not stop review");
    } finally {
      setCancellingId((cur) => (cur === reviewId ? null : cur));
    }
  };

  const reapplyReview = async (reviewId: string) => {
    try {
      await reviewApi.reapplyReview(spaceId, reviewId);
      onReviewsChanged();
      toast.success("Reapplying edits to latest version…");
    } catch (err) {
      toast.error((err as Error).message || "Could not reapply edits");
    }
  };

  const anchorLabel = formatAnchorLabel(pendingAnchor);

  return (
    <div className="review-comments-wrap" data-testid="review-comments-panel">
      {/* New comment composer */}
      <form
        className="review-comment-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submitComment();
        }}
      >
        {pendingAnchor ? (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <span className="review-anchor-pill">
              <MapPin size={11} />
              <span>{anchorLabel || "Selected place"}</span>
            </span>
            <button
              type="button"
              className="link-btn"
              onClick={onClearPendingAnchor}
              aria-label="Clear selected location"
            >
              Clear place
            </button>
          </div>
        ) : (
          <input
            className="review-input"
            value={manualAnchorRef}
            onChange={(e) => setManualAnchorRef(e.target.value)}
            placeholder={
              mode === "xlsx"
                ? "Click a cell in the sheet, or type e.g. Model!C14"
                : mode === "pdf"
                  ? "Select a page or region in the preview, or type Page 3"
                  : mode === "pptx"
                    ? "Pick a slide in the preview, or type Slide 2"
                    : "Click or select text in the preview to anchor, or add a note…"
            }
            aria-label="Optional document location"
          />
        )}
        {pendingAnchor?.quote && (
          <div className="review-quote-box">“{String(pendingAnchor.quote).slice(0, 220)}”</div>
        )}
        <MentionTextarea
          value={draftBody}
          onChange={setDraftBody}
          people={people.filter((p) => p.principal_id !== me)}
          placeholder="Write a review comment (type @ to notify a teammate)…"
          ariaLabel="New review comment"
          onSubmitShortcut={() => void submitComment()}
        />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span className="lbl" style={{ fontSize: 11 }}>
            ⌘Enter to post
          </span>
          <Button type="submit" size="sm" variant="default" disabled={!draftBody.trim() || posting}>
            {posting ? "Posting…" : "Add comment"}
          </Button>
        </div>
      </form>

      {/* Latest Apply-Comments status / change list */}
      {latestReview && (
        <div
          className={cn(
            "review-status-card",
            (latestReview.status === "stale" || latestReview.status === "failed") && "is-warn",
          )}
          data-testid="review-status-card"
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {["running", "ready", "applying"].includes(latestReview.status) ? (
                <Loader2 size={13} className="animate-spin text-blue-500" />
              ) : (
                <Sparkles size={13} style={{ color: "var(--brand-accent)" }} />
              )}
              <strong style={{ fontSize: 12.5 }}>
                {latestReview.status === "running"
                  ? "Working out edits for comments…"
                  : latestReview.status === "ready" || latestReview.status === "applying"
                    ? "Writing changes into the document…"
                    : latestReview.status === "done"
                      ? `Applied comments as v${latestReview.new_version ?? ""}`
                      : latestReview.status === "stale"
                        ? "A newer version was saved first"
                        : latestReview.status === "unchanged"
                          ? "No edits could be applied"
                          : latestReview.status === "cancelled"
                            ? "Stopped before finishing"
                            : "Could not apply comments"}
              </strong>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              {["running", "ready", "applying"].includes(latestReview.status) && latestReview.requested_by === me && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={cancellingId === latestReview.review_id}
                  onClick={() => void cancelReview(latestReview.review_id)}
                >
                  <Square size={11} />
                  {cancellingId === latestReview.review_id ? "Stopping…" : "Stop"}
                </Button>
              )}
              {latestReview.status === "stale" && (
                <Button size="sm" variant="accent" onClick={() => void reapplyReview(latestReview.review_id)}>
                  Apply to latest version
                </Button>
              )}
              {latestReview.status === "done" && latestReview.new_artifact_id && (
                <>
                  {latestReview.new_artifact_id !== artifact.artifact_id && (
                    <Button
                      size="sm"
                      variant="accent"
                      onClick={() => onOpenVersion(latestReview.new_artifact_id!)}
                    >
                      Open v{latestReview.new_version ?? ""}
                    </Button>
                  )}
                  {onCompareVersions && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        onCompareVersions({
                          leftId: latestReview.artifact_id,
                          rightId: latestReview.new_artifact_id!,
                        })
                      }
                    >
                      <GitCompare size={12} />
                      Compare
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>

          {latestReview.error && (
            <div style={{ fontSize: 12.5, color: "var(--alert-ink)" }}>{latestReview.error}</div>
          )}

          {latestReview.changes.length > 0 && (
            <div className="review-change-list">
              {latestReview.changes.map((ch, idx) => (
                <div key={`${ch.comment_id}-${idx}`} className="review-change-row">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <span style={{ fontWeight: 600 }}>{ch.place || "Document"}</span>
                    <Badge variant={ch.status === "applied" ? "success" : "warning"}>
                      {ch.status === "applied" ? "Applied" : "Refused"}
                    </Badge>
                  </div>
                  {ch.status === "applied" ? (
                    <div style={{ overflowWrap: "anywhere" }}>
                      {ch.before && <span className="review-del">{ch.before}</span>}{" "}
                      {ch.after && <span className="review-ins">{ch.after}</span>}
                    </div>
                  ) : (
                    <div className="lbl">{ch.reason}</div>
                  )}
                </div>
              ))}
            </div>
          )}

          {latestReview.not_done.length > 0 && (
            <div className="review-change-list">
              {latestReview.not_done.map((nd) => (
                <div key={nd.comment_id} className="review-change-row">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <span className="lbl">Left open</span>
                    <Badge variant="outline">Not edited</Badge>
                  </div>
                  <div style={{ fontSize: 12 }}>{nd.reason}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Filter & Apply bar */}
      <div className="review-filter-bar">
        <div className="tab-strip compact">
          <button type="button" className={cn(filter === "all" && "on")} onClick={() => setFilter("all")}>
            All ({comments.length})
          </button>
          <button type="button" className={cn(filter === "open" && "on")} onClick={() => setFilter("open")}>
            Open ({openComments.length})
          </button>
          <button type="button" className={cn(filter === "resolved" && "on")} onClick={() => setFilter("resolved")}>
            Resolved ({resolvedComments.length})
          </button>
        </div>

        {openComments.length > 0 && (canApplyDirectly || canApplyToSource) && (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button type="button" className="link-btn" onClick={toggleAllOpen}>
              {checkedIds.size === openComments.length ? "Clear ticks" : "Tick all open"}
            </button>
            <Button
              size="sm"
              variant={applyOpen ? "accent" : "outline"}
              disabled={Boolean(activeReview)}
              onClick={() => setApplyOpen((o) => !o)}
              data-testid="apply-comments-toggle"
            >
              <Sparkles size={12} />
              Apply comments{checkedIds.size > 0 ? ` (${checkedIds.size})` : ""}
            </Button>
          </div>
        )}
      </div>

      {/* PDF note when no source document exists */}
      {mode === "pdf" && openComments.length > 0 && sourceDocs.length === 0 && (
        <div className="safe-note" style={{ fontSize: 12 }}>
          PDFs are comment-only. Upload the source Word, Excel, PowerPoint, or Markdown file with the same name to apply these comments automatically.
        </div>
      )}

      {/* Apply comments configuration drawer */}
      {applyOpen && openComments.length > 0 && (
        <div className="review-apply-box" data-testid="apply-comments-box">
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>
            Apply {applyIds.length > MAX_APPLY ? `the first ${MAX_APPLY} of ${applyIds.length}` : applyCount} open comment
            {applyIds.length === 1 ? "" : "s"}
            {mode === "docx" ? " as Word tracked changes" : " as a new version"}
          </div>
          {applyIds.length > MAX_APPLY && (
            <div className="safe-note" style={{ fontSize: 12 }}>
              Up to {MAX_APPLY} comments can be applied at a time. The other {applyIds.length - MAX_APPLY} stay open. Apply again for them.
            </div>
          )}
          {canApplyToSource && (
            <label className="lbl" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              Apply to source document:
              <select
                className="version-select"
                value={selectedSourceId}
                onChange={(e) => setSelectedSourceId(e.target.value)}
              >
                {sourceDocs.map((d) => (
                  <option key={d.artifact_id} value={d.artifact_id}>
                    {d.title} (v{d.version}, {d.render_mode.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>
          )}
          <textarea
            rows={2}
            className="review-textarea"
            value={applyInstruction}
            onChange={(e) => setApplyInstruction(e.target.value)}
            placeholder="Optional instruction for the agent (e.g., keep tone concise)…"
          />
          {applyError && <div style={{ fontSize: 12, color: "var(--alert-ink)" }}>{applyError}</div>}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              Agent:
              <select
                className="version-select"
                value={applyRole}
                onChange={(e) => setApplyRole(e.target.value as ReviewRole)}
              >
                <option value="lead">@lead</option>
                <option value="analyst">@analyst</option>
                <option value="researcher">@researcher</option>
                <option value="reviewer">@reviewer</option>
              </select>
            </label>
            <div style={{ display: "flex", gap: 6 }}>
              <Button size="sm" variant="ghost" onClick={() => setApplyOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="accent" disabled={applying} onClick={() => void startApply()}>
                {applying ? "Starting…" : "Apply now"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Comment list */}
      {visibleComments.length === 0 ? (
        <div className="lbl" style={{ padding: "8px 2px" }}>
          {filter === "open"
            ? "No open comments."
            : filter === "resolved"
              ? "No resolved comments."
              : "No comments yet. Click or select anywhere in the document to add one."}
        </div>
      ) : (
        visibleComments.map((c) => {
          const matchState = commentMatchesCurrentVersion(c, {
            currentArtifactId: artifact.artifact_id,
            mode,
            textContent,
            blocks,
            chartSpec,
          });
          const label = formatAnchorLabel(c.anchor);
          const quote = typeof c.anchor?.quote === "string" ? c.anchor.quote : "";
          const settledVer = c.settled_by_artifact_id
            ? versionById.get(c.settled_by_artifact_id)
            : undefined;
          const isMine = c.author === me;
          const isDeleted = Boolean(c.deleted_at);
          const replies = c.replies ?? [];

          return (
            <div
              key={c.comment_id}
              id={`review-cmt-${c.comment_id}`}
              className={cn(
                "review-comment-card",
                selectedCommentId === c.comment_id && "is-selected",
                c.status === "resolved" && "is-resolved",
              )}
              data-testid={`review-comment-${c.comment_id}`}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", minWidth: 0 }}>
                  {c.status === "open" && !isDeleted && (canApplyDirectly || canApplyToSource) && (
                    <input
                      type="checkbox"
                      aria-label={`Select comment by ${c.author_name || c.author}`}
                      checked={checkedIds.has(c.comment_id)}
                      onChange={() => toggleChecked(c.comment_id)}
                    />
                  )}
                  <strong style={{ fontSize: 12.5 }}>{c.author_name || c.author}</strong>
                  {label && (
                    <button
                      type="button"
                      className="review-anchor-pill is-clickable"
                      title="Jump to this place in the document"
                      onClick={() => onSelectComment(c)}
                    >
                      <MapPin size={10} />
                      <span>{label}</span>
                    </button>
                  )}
                  {matchState === "earlier" && (
                    <Badge variant="outline">
                      On {c.version ? `v${c.version}` : "earlier version"}
                    </Badge>
                  )}
                  <Badge variant={c.status === "open" ? "warning" : "success"}>
                    {c.status === "open" ? "Open" : "Resolved"}
                  </Badge>
                  <span className="lbl" style={{ fontSize: 11 }}>
                    {dateTime(c.created_at)}
                    {c.edited_at ? " · edited" : ""}
                  </span>
                </div>

                {!isDeleted && (
                  <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      title={c.status === "open" ? "Resolve comment" : "Reopen comment"}
                      onClick={() => void toggleStatus(c)}
                    >
                      {c.status === "open" ? <Check size={12} /> : <RotateCcw size={12} />}
                    </Button>
                    {isMine && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Edit comment"
                          aria-label="Edit comment"
                          onClick={() => {
                            setEditingId(c.comment_id);
                            setEditDraft(c.body);
                          }}
                        >
                          <Pencil size={12} />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Delete comment"
                          aria-label="Delete comment"
                          onClick={() => void deleteComment(c)}
                        >
                          <Trash2 size={12} />
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {quote && (
                <button
                  type="button"
                  className="review-quote-box"
                  style={{ border: 0, borderLeft: "2px solid var(--brand-accent)", textAlign: "left", cursor: "pointer" }}
                  onClick={() => onSelectComment(c)}
                >
                  “{quote.slice(0, 220)}”
                </button>
              )}

              {isDeleted ? (
                <div className="lbl" style={{ fontStyle: "italic" }}>
                  Comment deleted
                </div>
              ) : editingId === c.comment_id ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <MentionTextarea
                    value={editDraft}
                    onChange={setEditDraft}
                    people={people.filter((p) => p.principal_id !== me)}
                    placeholder="Edit comment…"
                    ariaLabel="Edit comment"
                    autoFocus
                    onSubmitShortcut={() => void submitEdit(c.comment_id)}
                  />
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      variant="accent"
                      disabled={!editDraft.trim() || savingEdit}
                      onClick={() => void submitEdit(c.comment_id)}
                    >
                      Save
                    </Button>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: 13, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.body}</div>
              )}

              {settledVer && (
                <div>
                  <button
                    type="button"
                    className="link-btn"
                    style={{ fontSize: 11.5 }}
                    onClick={() => onOpenVersion(settledVer.artifact_id)}
                  >
                    Settled in v{settledVer.version}
                  </button>
                </div>
              )}

              {/* Replies */}
              {replies.length > 0 && (
                <div className="review-replies">
                  {replies.map((r) => (
                    <div key={r.comment_id} className="review-reply-item">
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <strong style={{ fontSize: 12 }}>{r.author_name || r.author}</strong>
                          <span className="lbl" style={{ fontSize: 11 }}>
                            {dateTime(r.created_at)}
                            {r.edited_at ? " · edited" : ""}
                          </span>
                        </div>
                        {r.author === me && (
                          <div style={{ display: "flex", gap: 2 }}>
                            <button
                              type="button"
                              className="icon-tiny"
                              aria-label="Edit reply"
                              onClick={() => {
                                setEditingId(r.comment_id);
                                setEditDraft(r.body);
                              }}
                            >
                              <Pencil size={11} />
                            </button>
                            <button
                              type="button"
                              className="icon-tiny"
                              aria-label="Delete reply"
                              onClick={() => void deleteComment(r)}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        )}
                      </div>
                      {editingId === r.comment_id ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                          <MentionTextarea
                            value={editDraft}
                            onChange={setEditDraft}
                            people={people.filter((p) => p.principal_id !== me)}
                            placeholder="Edit reply…"
                            ariaLabel="Edit reply"
                            autoFocus
                            onSubmitShortcut={() => void submitEdit(r.comment_id)}
                          />
                          <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                            <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              variant="accent"
                              disabled={!editDraft.trim() || savingEdit}
                              onClick={() => void submitEdit(r.comment_id)}
                            >
                              Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{r.body}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Reply button / inline form */}
              {!isDeleted && (
                <div>
                  {replyTargetId === c.comment_id ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                      <MentionTextarea
                        value={replyDraft}
                        onChange={setReplyDraft}
                        people={people.filter((p) => p.principal_id !== me)}
                        placeholder="Write a reply…"
                        ariaLabel="Write a reply"
                        autoFocus
                        onSubmitShortcut={() => void submitReply(c.comment_id)}
                      />
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setReplyTargetId(null);
                            setReplyDraft("");
                          }}
                        >
                          <X size={12} />
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          variant="accent"
                          disabled={!replyDraft.trim() || postingReply}
                          onClick={() => void submitReply(c.comment_id)}
                        >
                          {postingReply ? "Replying…" : "Reply"}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="link-btn"
                      style={{ fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 4 }}
                      onClick={() => {
                        setReplyTargetId(c.comment_id);
                        setReplyDraft("");
                      }}
                    >
                      <Reply size={11} />
                      Reply
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
