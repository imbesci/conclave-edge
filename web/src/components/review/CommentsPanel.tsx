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
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import type {
  Artifact,
  ArtifactComment,
  ArtifactVersion,
  ChartSpec,
  Person,
  ThreadModelPref,
} from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import { useFeature } from "@/lib/feature-flags";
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
import { useSpace } from "@/lib/space-context";
import { cn, dateTime } from "@/lib/utils";
import { ModeSelect } from "../ui/ModeSelect";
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

const INPUT_CLS =
  "h-8 rounded-md border border-[var(--input)] bg-[var(--card)] px-[9px] font-[inherit] text-[12.5px] text-[var(--text)] box-border";
const QUOTE_CLS =
  "rounded-r border-l-2 border-l-[var(--brand-accent)] bg-[var(--panel)] px-2 py-[3px] text-[12px] text-[var(--muted-text)] [overflow-wrap:anywhere]";
const DEL_CLS = "rounded-[3px] bg-[rgba(225,29,72,0.1)] px-[3px] text-[var(--alert-ink)] line-through";
const INS_CLS = "rounded-[3px] bg-[rgba(5,150,105,0.12)] px-[3px] font-medium text-[var(--ok)]";

function parseManualAnchor(mode: string, raw: string): ReviewAnchor {
  const s = raw.trim();
  if (!s) return {};
  if (mode === "xlsx") {
    const bang = s.lastIndexOf("!");
    return bang > 0
      ? { kind: "cell", sheet: s.slice(0, bang).replace(/^'|'$/g, ""), range: s.slice(bang + 1).trim() }
      : { ref: s };
  }
  if (mode === "pdf" || mode === "pptx") {
    const m = /(\d+)/.exec(s);
    if (m)
      return mode === "pdf" ? { kind: "page", page: Number(m[1]) } : { kind: "slide", slide: Number(m[1]) };
  }
  return { ref: s };
}

function reviewHeadline(r: ArtifactReview): string {
  switch (r.status) {
    case "running":
      return "Working out edits for comments…";
    case "ready":
    case "applying":
      return "Writing changes into the document…";
    case "done":
      return `Applied comments as v${r.new_version ?? ""}`;
    case "stale":
      return "A newer version was saved first";
    case "unchanged":
      return "No edits could be applied";
    case "cancelled":
      return "Stopped before finishing";
    default:
      return "Could not apply comments";
  }
}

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
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  useEffect(() => {
    if (!value) setMention(null);
  }, [value]);
  const candidates = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    return people
      .filter(
        (p) => !q || p.principal_id.toLowerCase().includes(q) || p.display_name.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [mention, people]);
  const [idx, setIdx] = useState(0);
  const detect = (val: string, cursor: number) => {
    const m = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(val.slice(0, cursor));
    if (!m) return setMention(null);
    const query = m[1] ?? "";
    setMention({ start: cursor - query.length - 1, query });
    setIdx(0);
  };
  const ref = useRef<HTMLTextAreaElement>(null);
  const apply = (p: Person) => {
    if (!mention) return;
    const cursor = ref.current?.selectionStart ?? value.length;
    onChange(`${value.slice(0, mention.start)}@${p.principal_id} ${value.slice(cursor)}`);
    setMention(null);
    window.setTimeout(() => {
      const pos = mention.start + p.principal_id.length + 2;
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    }, 0);
  };
  return (
    <div className="relative">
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
          detect(e.currentTarget.value, e.currentTarget.selectionStart ?? e.currentTarget.value.length)
        }
        onKeyDown={(e) => {
          if (mention && candidates.length > 0) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setIdx((i) =>
                e.key === "ArrowDown"
                  ? (i + 1) % candidates.length
                  : (i - 1 + candidates.length) % candidates.length,
              );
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

function InlineEditForm({
  value,
  onChange,
  people,
  placeholder,
  ariaLabel,
  saving,
  className,
  onCancel,
  onSave,
}: {
  value: string;
  onChange: (v: string) => void;
  people: Person[];
  placeholder: string;
  ariaLabel: string;
  saving: boolean;
  className?: string;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <MentionTextarea
        value={value}
        onChange={onChange}
        people={people}
        placeholder={placeholder}
        ariaLabel={ariaLabel}
        autoFocus
        onSubmitShortcut={onSave}
      />
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" disabled={!value.trim() || saving} onClick={onSave}>
          Save
        </Button>
      </div>
    </div>
  );
}

type UseApplyTargetOptions = {
  spaceId: string;
  artifact: Artifact;
  mode: string;
  reviews: ArtifactReview[];
  selectedCommentId: string | null;
  openComments: ArtifactComment[];
  setCheckedIds: Dispatch<SetStateAction<Set<string>>>;
};

function useApplyTarget({
  spaceId,
  artifact,
  mode,
  reviews,
  selectedCommentId,
  openComments,
  setCheckedIds,
}: UseApplyTargetOptions) {
  useEffect(() => {
    const valid = new Set(openComments.map((c) => c.comment_id));
    setCheckedIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [openComments]);
  const [sourceDocs, setSourceDocs] = useState<SourceDocumentCandidate[]>([]);
  const [selectedSourceId, setSelectedSourceId] = useState<string>("");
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
      .catch(() => alive && setSourceDocs([]));
    return () => {
      alive = false;
    };
  }, [spaceId, artifact.artifact_id, mode]);
  const latestReview = reviews[0] ?? null;
  const activeReview = reviews.find((r) => ["running", "ready", "applying"].includes(r.status)) ?? null;
  const canApplyDirectly = APPLYABLE_MODES.has(mode);
  const canApplyToSource = mode === "pdf" && sourceDocs.length > 0;
  const canApply = canApplyDirectly || canApplyToSource;
  useEffect(() => {
    if (selectedCommentId) {
      document
        .getElementById(`review-cmt-${selectedCommentId}`)
        ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [selectedCommentId]);
  return {
    sourceDocs,
    selectedSourceId,
    setSelectedSourceId,
    latestReview,
    activeReview,
    canApplyToSource,
    canApply,
  };
}

type UseCommentActionsOptions = {
  spaceId: string;
  artifact: Artifact;
  onCommentsChanged: () => void;
  setCheckedIds: Dispatch<SetStateAction<Set<string>>>;
  setReplyTargetId: Dispatch<SetStateAction<string | null>>;
  replyDraft: string;
  setReplyDraft: Dispatch<SetStateAction<string>>;
  postingReply: boolean;
  setPostingReply: Dispatch<SetStateAction<boolean>>;
};

function useCommentActions({
  spaceId,
  artifact,
  onCommentsChanged,
  setCheckedIds,
  setReplyTargetId,
  replyDraft,
  setReplyDraft,
  postingReply,
  setPostingReply,
}: UseCommentActionsOptions) {
  const submitReply = async (parentId: string) => {
    const trimmed = replyDraft.trim();
    if (!trimmed || postingReply) return;
    setPostingReply(true);
    try {
      await reviewApi.addComment(spaceId, artifact.artifact_id, { body: trimmed, reply_to: parentId });
      setReplyDraft("");
      setReplyTargetId(null);
      onCommentsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not add reply");
    } finally {
      setPostingReply(false);
    }
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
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
    try {
      await reviewApi.setCommentStatus(
        spaceId,
        artifact.artifact_id,
        c.comment_id,
        c.status === "open" ? "resolved" : "open",
      );
      onCommentsChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update comment");
    }
  };
  const deleteComment = async (c: ArtifactComment) => {
    if (
      !(await confirmDialog({
        title: "Delete this comment?",
        body: "This cannot be undone.",
        confirm: "Delete",
        danger: true,
      }))
    )
      return;
    try {
      await reviewApi.deleteComment(spaceId, artifact.artifact_id, c.comment_id);
      onCommentsChanged();
      toast.success("Comment deleted");
    } catch (err) {
      toast.error((err as Error).message || "Could not delete comment");
    }
  };
  const toggleChecked = (id: string) =>
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return {
    submitReply,
    editingId,
    setEditingId,
    editDraft,
    setEditDraft,
    savingEdit,
    submitEdit,
    toggleStatus,
    deleteComment,
    toggleChecked,
  };
}

type UseApplyCommentsOptions = {
  spaceId: string;
  artifact: Artifact;
  mode: string;
  modelPref: ThreadModelPref | undefined;
  onCommentsChanged: () => void;
  onReviewsChanged: () => void;
  onOpenVersion: (artifactId: string) => void;
  checkedIds: Set<string>;
  setCheckedIds: Dispatch<SetStateAction<Set<string>>>;
  selectedSourceId: string;
  applyIds: string[];
  canModelPicker: boolean;
  setApplyOpen: Dispatch<SetStateAction<boolean>>;
};

function useApplyComments({
  spaceId,
  artifact,
  mode,
  modelPref,
  onCommentsChanged,
  onReviewsChanged,
  onOpenVersion,
  checkedIds,
  setCheckedIds,
  selectedSourceId,
  applyIds,
  canModelPicker,
  setApplyOpen,
}: UseApplyCommentsOptions): {
  applyInstruction: string;
  setApplyInstruction: Dispatch<SetStateAction<string>>;
  applyRole: ReviewRole;
  setApplyRole: Dispatch<SetStateAction<ReviewRole>>;
  applying: boolean;
  applyError: string | null;
  startApply: () => Promise<void>;
  cancellingId: string | null;
  cancelReview: (reviewId: string) => Promise<void>;
  reapplyReview: (reviewId: string) => Promise<void>;
} {
  const [applyInstruction, setApplyInstruction] = useState("");
  const [applyRole, setApplyRole] = useState<ReviewRole>("lead");
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const startApply = async () => {
    const ids = applyIds;
    const targetArtifactId = mode === "pdf" ? selectedSourceId : artifact.artifact_id;
    if (ids.length === 0 || applying || !targetArtifactId) return;
    setApplying(true);
    setApplyError(null);
    try {
      await reviewApi.applyComments(spaceId, targetArtifactId, {
        comment_ids: ids.slice(0, MAX_APPLY),
        comments_on: mode === "pdf" ? artifact.artifact_id : undefined,
        instruction: applyInstruction.trim(),
        role: applyRole,
        model_id: canModelPicker ? modelPref?.modelId : undefined,
        thinking_level: canModelPicker ? modelPref?.thinkingLevel : undefined,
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
      if (mode === "pdf" && targetArtifactId !== artifact.artifact_id) onOpenVersion(targetArtifactId);
    } catch (err) {
      const msg = (err as Error).message || "Could not start applying comments";
      setApplyError(msg);
      toast.error(msg);
    } finally {
      setApplying(false);
    }
  };
  const [cancellingId, setCancellingId] = useState<string | null>(null);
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
  return {
    applyInstruction,
    setApplyInstruction,
    applyRole,
    setApplyRole,
    applying,
    applyError,
    startApply,
    cancellingId,
    cancelReview,
    reapplyReview,
  };
}

type NewCommentFormProps = {
  mode: string;
  pendingAnchor: ReviewAnchor | null;
  onClearPendingAnchor: () => void;
  otherPeople: Person[];
  draftBody: string;
  setDraftBody: Dispatch<SetStateAction<string>>;
  manualAnchorRef: string;
  setManualAnchorRef: Dispatch<SetStateAction<string>>;
  posting: boolean;
  submitComment: () => Promise<void>;
  anchorLabel: string;
};

function NewCommentForm({
  mode,
  pendingAnchor,
  onClearPendingAnchor,
  otherPeople,
  draftBody,
  setDraftBody,
  manualAnchorRef,
  setManualAnchorRef,
  posting,
  submitComment,
  anchorLabel,
}: NewCommentFormProps) {
  return (
    <form
      className="relative flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void submitComment();
      }}
    >
      {pendingAnchor ? (
        <div className="flex items-center justify-between gap-1.5">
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
          className={INPUT_CLS}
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
      {pendingAnchor?.quote && <div className={QUOTE_CLS}>“{String(pendingAnchor.quote).slice(0, 220)}”</div>}
      <MentionTextarea
        value={draftBody}
        onChange={setDraftBody}
        people={otherPeople}
        placeholder="Write a review comment (type @ to notify a teammate)…"
        ariaLabel="New review comment"
        onSubmitShortcut={() => void submitComment()}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="lbl text-[11px]">⌘Enter to post</span>
        <Button type="submit" size="sm" variant="default" disabled={!draftBody.trim() || posting}>
          {posting ? "Posting…" : "Add comment"}
        </Button>
      </div>
    </form>
  );
}

type LatestReviewCardProps = {
  me: string;
  artifact: Artifact;
  onOpenVersion: (artifactId: string) => void;
  onCompareVersions: ((pair: { leftId: string; rightId: string }) => void) | undefined;
  closed: boolean | undefined;
  latestReview: ArtifactReview;
  cancellingId: string | null;
  cancelReview: (reviewId: string) => Promise<void>;
  reapplyReview: (reviewId: string) => Promise<void>;
  latestRunning: boolean;
};

function LatestReviewCard({
  me,
  artifact,
  onOpenVersion,
  onCompareVersions,
  closed,
  latestReview,
  cancellingId,
  cancelReview,
  reapplyReview,
  latestRunning,
}: LatestReviewCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-[10px] border px-3 py-2.5",
        latestReview.status === "stale" || latestReview.status === "failed"
          ? "border-[var(--warn-line)] bg-[var(--warn-bg)]"
          : "border-[var(--line)] bg-[var(--card)]",
      )}
      data-testid="review-status-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {latestRunning ? (
            <Loader2 size={13} className="animate-spin text-blue-500" />
          ) : (
            <Sparkles size={13} className="text-[var(--brand-accent)]" />
          )}
          <strong className="text-[12.5px]">{reviewHeadline(latestReview)}</strong>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {latestRunning && latestReview.requested_by === me && (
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
          {latestReview.status === "stale" && !closed && (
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
        <div className="text-[12.5px] text-[var(--alert-ink)]">{latestReview.error}</div>
      )}

      {latestReview.changes.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {latestReview.changes.map((ch, idx) => (
            <div
              key={`${ch.comment_id}-${idx}`}
              className="flex flex-col gap-[3px] rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-[12px]"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="font-semibold">{ch.place || "Document"}</span>
                <Badge variant={ch.status === "applied" ? "success" : "warning"}>
                  {ch.status === "applied" ? "Applied" : "Refused"}
                </Badge>
              </div>
              {ch.status === "applied" ? (
                <div className="[overflow-wrap:anywhere]">
                  {ch.before && <span className={DEL_CLS}>{ch.before}</span>}{" "}
                  {ch.after && <span className={INS_CLS}>{ch.after}</span>}
                </div>
              ) : (
                <div className="lbl">{ch.reason}</div>
              )}
            </div>
          ))}
        </div>
      )}

      {latestReview.not_done.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {latestReview.not_done.map((nd) => (
            <div
              key={nd.comment_id}
              className="flex flex-col gap-[3px] rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-[12px]"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="lbl">Left open</span>
                <Badge variant="outline">Not edited</Badge>
              </div>
              <div className="text-[12px]">{nd.reason}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type CommentFiltersProps = {
  comments: ArtifactComment[];
  closed: boolean | undefined;
  openComments: ArtifactComment[];
  resolvedComments: ArtifactComment[];
  filter: "open" | "resolved" | "all";
  setFilter: Dispatch<SetStateAction<"open" | "resolved" | "all">>;
  checkedIds: Set<string>;
  activeReview: ArtifactReview | null;
  canApply: boolean;
  toggleAllOpen: () => void;
  applyOpen: boolean;
  setApplyOpen: Dispatch<SetStateAction<boolean>>;
};

function CommentFilters({
  comments,
  closed,
  openComments,
  resolvedComments,
  filter,
  setFilter,
  checkedIds,
  activeReview,
  canApply,
  toggleAllOpen,
  applyOpen,
  setApplyOpen,
}: CommentFiltersProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="tab-strip compact">
        {(
          [
            ["all", `All (${comments.length})`],
            ["open", `Open (${openComments.length})`],
            ["resolved", `Resolved (${resolvedComments.length})`],
          ] as const
        ).map(([id, lbl]) => (
          <button key={id} type="button" className={cn(filter === id && "on")} onClick={() => setFilter(id)}>
            {lbl}
          </button>
        ))}
      </div>

      {!closed && openComments.length > 0 && canApply && (
        <div className="flex items-center gap-1.5">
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
  );
}

type ApplyCommentsBoxProps = {
  mode: string;
  sourceDocs: SourceDocumentCandidate[];
  selectedSourceId: string;
  setSelectedSourceId: Dispatch<SetStateAction<string>>;
  canApplyToSource: boolean;
  applyIds: string[];
  applyCount: number;
  setApplyOpen: Dispatch<SetStateAction<boolean>>;
  applyInstruction: string;
  setApplyInstruction: Dispatch<SetStateAction<string>>;
  applyRole: ReviewRole;
  setApplyRole: Dispatch<SetStateAction<ReviewRole>>;
  applying: boolean;
  applyError: string | null;
  startApply: () => Promise<void>;
};

function ApplyCommentsBox({
  mode,
  sourceDocs,
  selectedSourceId,
  setSelectedSourceId,
  canApplyToSource,
  applyIds,
  applyCount,
  setApplyOpen,
  applyInstruction,
  setApplyInstruction,
  applyRole,
  setApplyRole,
  applying,
  applyError,
  startApply,
}: ApplyCommentsBoxProps) {
  return (
    <div
      className="flex flex-col gap-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--accent-bg)] px-3 py-2.5"
      data-testid="apply-comments-box"
    >
      <div className="text-[12.5px] font-semibold">
        Apply {applyIds.length > MAX_APPLY ? `the first ${MAX_APPLY} of ${applyIds.length}` : applyCount} open
        comment
        {applyIds.length === 1 ? "" : "s"}
        {mode === "docx" ? " as Word tracked changes" : " as a new version"}
      </div>
      {applyIds.length > MAX_APPLY && (
        <div className="safe-note text-[12px]">
          Up to {MAX_APPLY} comments can be applied at a time. The other {applyIds.length - MAX_APPLY} stay
          open. Apply again for them.
        </div>
      )}
      {canApplyToSource && (
        <label className="lbl flex items-center gap-1.5">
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
      {applyError && <div className="text-[12px] text-[var(--alert-ink)]">{applyError}</div>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="lbl inline-flex items-center gap-1.5">
          Mode:
          <ModeSelect className="version-select" value={applyRole} onChange={setApplyRole} />
        </label>
        <div className="flex gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setApplyOpen(false)}>
            Cancel
          </Button>
          <Button size="sm" variant="accent" disabled={applying} onClick={() => void startApply()}>
            {applying ? "Starting…" : "Apply now"}
          </Button>
        </div>
      </div>
    </div>
  );
}

type CommentHeaderProps = {
  me: string;
  onSelectComment: (comment: ArtifactComment) => void;
  closed: boolean | undefined;
  checkedIds: Set<string>;
  canApply: boolean;
  setEditingId: Dispatch<SetStateAction<string | null>>;
  setEditDraft: Dispatch<SetStateAction<string>>;
  toggleStatus: (c: ArtifactComment) => Promise<void>;
  deleteComment: (c: ArtifactComment) => Promise<void>;
  toggleChecked: (id: string) => void;
  c: ArtifactComment;
  matchState: "exact" | "matched" | "earlier";
  label: string;
  isDeleted: boolean;
};

function CommentHeader({
  me,
  onSelectComment,
  closed,
  checkedIds,
  canApply,
  setEditingId,
  setEditDraft,
  toggleStatus,
  deleteComment,
  toggleChecked,
  c,
  matchState,
  label,
  isDeleted,
}: CommentHeaderProps) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {!closed && c.status === "open" && !isDeleted && canApply && (
          <input
            type="checkbox"
            aria-label={`Select comment by ${c.author_name || c.author}`}
            checked={checkedIds.has(c.comment_id)}
            onChange={() => toggleChecked(c.comment_id)}
          />
        )}
        <strong className="text-[12.5px]">{c.author_name || c.author}</strong>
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
          <Badge variant="outline">On {c.version ? `v${c.version}` : "earlier version"}</Badge>
        )}
        <Badge variant={c.status === "open" ? "warning" : "success"}>
          {c.status === "open" ? "Open" : "Resolved"}
        </Badge>
        <span className="lbl text-[11px]">
          {dateTime(c.created_at)}
          {c.edited_at ? " · edited" : ""}
        </span>
      </div>

      {!isDeleted && !closed && (
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            size="sm"
            variant="ghost"
            title={c.status === "open" ? "Resolve comment" : "Reopen comment"}
            onClick={() => void toggleStatus(c)}
          >
            {c.status === "open" ? <Check size={12} /> : <RotateCcw size={12} />}
          </Button>
          {c.author === me && (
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
  );
}

type CommentRepliesProps = {
  me: string;
  closed: boolean | undefined;
  otherPeople: Person[];
  editingId: string | null;
  setEditingId: Dispatch<SetStateAction<string | null>>;
  editDraft: string;
  setEditDraft: Dispatch<SetStateAction<string>>;
  savingEdit: boolean;
  submitEdit: (commentId: string) => Promise<void>;
  deleteComment: (c: ArtifactComment) => Promise<void>;
  replies: ArtifactComment[];
};

function CommentReplies({
  me,
  closed,
  otherPeople,
  editingId,
  setEditingId,
  editDraft,
  setEditDraft,
  savingEdit,
  submitEdit,
  deleteComment,
  replies,
}: CommentRepliesProps) {
  return (
    <div className="mt-1 flex flex-col gap-2 border-l-2 border-l-[var(--line)] pl-3">
      {replies.map((r) => (
        <div key={r.comment_id} className="flex flex-col gap-0.5 text-[12.5px]">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <strong className="text-[12px]">{r.author_name || r.author}</strong>
              <span className="lbl text-[11px]">
                {dateTime(r.created_at)}
                {r.edited_at ? " · edited" : ""}
              </span>
            </div>
            {r.author === me && !closed && (
              <div className="flex gap-0.5">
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
            <InlineEditForm
              value={editDraft}
              onChange={setEditDraft}
              people={otherPeople}
              placeholder="Edit reply…"
              ariaLabel="Edit reply"
              saving={savingEdit}
              className="mt-1"
              onCancel={() => setEditingId(null)}
              onSave={() => void submitEdit(r.comment_id)}
            />
          ) : (
            <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{r.body}</div>
          )}
        </div>
      ))}
    </div>
  );
}

type CommentReplyBoxProps = {
  otherPeople: Person[];
  replyTargetId: string | null;
  setReplyTargetId: Dispatch<SetStateAction<string | null>>;
  replyDraft: string;
  setReplyDraft: Dispatch<SetStateAction<string>>;
  postingReply: boolean;
  submitReply: (parentId: string) => Promise<void>;
  c: ArtifactComment;
};

function CommentReplyBox({
  otherPeople,
  replyTargetId,
  setReplyTargetId,
  replyDraft,
  setReplyDraft,
  postingReply,
  submitReply,
  c,
}: CommentReplyBoxProps) {
  return (
    <div>
      {replyTargetId === c.comment_id ? (
        <div className="mt-1 flex flex-col gap-1.5">
          <MentionTextarea
            value={replyDraft}
            onChange={setReplyDraft}
            people={otherPeople}
            placeholder="Write a reply…"
            ariaLabel="Write a reply"
            autoFocus
            onSubmitShortcut={() => void submitReply(c.comment_id)}
          />
          <div className="flex justify-end gap-1.5">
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
          className="link-btn inline-flex items-center gap-1 text-[11.5px]"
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
  const { closed } = useSpace();
  const otherPeople = useMemo(() => people.filter((p) => p.principal_id !== me), [people, me]);
  const openComments = useMemo(
    () => comments.filter((c) => c.status === "open" && !c.deleted_at),
    [comments],
  );
  const resolvedComments = useMemo(() => comments.filter((c) => c.status === "resolved"), [comments]);
  const [filter, setFilter] = useState<"all" | "open" | "resolved">("all");
  const visibleComments =
    filter === "open" ? openComments : filter === "resolved" ? resolvedComments : comments;
  const versionById = useMemo(() => new Map(versions.map((v) => [v.artifact_id, v])), [versions]);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const {
    sourceDocs,
    selectedSourceId,
    setSelectedSourceId,
    latestReview,
    activeReview,
    canApplyToSource,
    canApply,
  } = useApplyTarget({ spaceId, artifact, mode, reviews, selectedCommentId, openComments, setCheckedIds });
  const [draftBody, setDraftBody] = useState("");
  const [manualAnchorRef, setManualAnchorRef] = useState("");
  const [posting, setPosting] = useState(false);
  const submitComment = async () => {
    const trimmed = draftBody.trim();
    if (!trimmed || posting) return;
    setPosting(true);
    try {
      const anchor = pendingAnchor ?? parseManualAnchor(mode, manualAnchorRef);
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
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [postingReply, setPostingReply] = useState(false);
  const {
    submitReply,
    editingId,
    setEditingId,
    editDraft,
    setEditDraft,
    savingEdit,
    submitEdit,
    toggleStatus,
    deleteComment,
    toggleChecked,
  } = useCommentActions({
    spaceId,
    artifact,
    onCommentsChanged,
    setCheckedIds,
    setReplyTargetId,
    replyDraft,
    setReplyDraft,
    postingReply,
    setPostingReply,
  });
  const toggleAllOpen = () =>
    setCheckedIds(
      checkedIds.size === openComments.length ? new Set() : new Set(openComments.map((c) => c.comment_id)),
    );
  const applyIds = checkedIds.size > 0 ? Array.from(checkedIds) : openComments.map((c) => c.comment_id);
  const applyCount = Math.min(applyIds.length, MAX_APPLY);
  const canModelPicker = useFeature("model_picker");
  const [applyOpen, setApplyOpen] = useState(false);
  const {
    applyInstruction,
    setApplyInstruction,
    applyRole,
    setApplyRole,
    applying,
    applyError,
    startApply,
    cancellingId,
    cancelReview,
    reapplyReview,
  } = useApplyComments({
    spaceId,
    artifact,
    mode,
    modelPref,
    onCommentsChanged,
    onReviewsChanged,
    onOpenVersion,
    checkedIds,
    setCheckedIds,
    selectedSourceId,
    applyIds,
    canModelPicker,
    setApplyOpen,
  });
  const anchorLabel = formatAnchorLabel(pendingAnchor);
  const latestRunning = Boolean(
    latestReview && ["running", "ready", "applying"].includes(latestReview.status),
  );
  return (
    <div className="flex flex-col gap-3 p-3.5" data-testid="review-comments-panel">
      {!closed && (
        <NewCommentForm
          mode={mode}
          pendingAnchor={pendingAnchor}
          onClearPendingAnchor={onClearPendingAnchor}
          otherPeople={otherPeople}
          draftBody={draftBody}
          setDraftBody={setDraftBody}
          manualAnchorRef={manualAnchorRef}
          setManualAnchorRef={setManualAnchorRef}
          posting={posting}
          submitComment={submitComment}
          anchorLabel={anchorLabel}
        />
      )}

      {latestReview && (
        <LatestReviewCard
          me={me}
          artifact={artifact}
          onOpenVersion={onOpenVersion}
          onCompareVersions={onCompareVersions}
          closed={closed}
          latestReview={latestReview}
          cancellingId={cancellingId}
          cancelReview={cancelReview}
          reapplyReview={reapplyReview}
          latestRunning={latestRunning}
        />
      )}

      <CommentFilters
        comments={comments}
        closed={closed}
        openComments={openComments}
        resolvedComments={resolvedComments}
        filter={filter}
        setFilter={setFilter}
        checkedIds={checkedIds}
        activeReview={activeReview}
        canApply={canApply}
        toggleAllOpen={toggleAllOpen}
        applyOpen={applyOpen}
        setApplyOpen={setApplyOpen}
      />

      {!closed && mode === "pdf" && openComments.length > 0 && sourceDocs.length === 0 && (
        <div className="safe-note text-[12px]">
          PDFs are comment-only. Upload the source Word, Excel, PowerPoint, or Markdown file with the same
          name to apply these comments automatically.
        </div>
      )}

      {applyOpen && !closed && openComments.length > 0 && (
        <ApplyCommentsBox
          mode={mode}
          sourceDocs={sourceDocs}
          selectedSourceId={selectedSourceId}
          setSelectedSourceId={setSelectedSourceId}
          canApplyToSource={canApplyToSource}
          applyIds={applyIds}
          applyCount={applyCount}
          setApplyOpen={setApplyOpen}
          applyInstruction={applyInstruction}
          setApplyInstruction={setApplyInstruction}
          applyRole={applyRole}
          setApplyRole={setApplyRole}
          applying={applying}
          applyError={applyError}
          startApply={startApply}
        />
      )}

      {visibleComments.length === 0 ? (
        <div className="lbl px-0.5 py-2">
          {filter === "open"
            ? "No open comments."
            : filter === "resolved"
              ? "No resolved comments."
              : closed
                ? "No comments."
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
          const settledVer = c.settled_by_artifact_id ? versionById.get(c.settled_by_artifact_id) : undefined;
          const isDeleted = Boolean(c.deleted_at);
          const replies = c.replies ?? [];

          return (
            <div
              key={c.comment_id}
              id={`review-cmt-${c.comment_id}`}
              className={cn(
                "flex flex-col gap-1.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 py-2.5 transition-[border-color] duration-150",
                selectedCommentId === c.comment_id &&
                  "border-[var(--brand-accent)] shadow-[0_0_0_1px_var(--brand-accent)]",
                c.status === "resolved" && "opacity-72",
              )}
              data-testid={`review-comment-${c.comment_id}`}
            >
              <CommentHeader
                me={me}
                onSelectComment={onSelectComment}
                closed={closed}
                checkedIds={checkedIds}
                canApply={canApply}
                setEditingId={setEditingId}
                setEditDraft={setEditDraft}
                toggleStatus={toggleStatus}
                deleteComment={deleteComment}
                toggleChecked={toggleChecked}
                c={c}
                matchState={matchState}
                label={label}
                isDeleted={isDeleted}
              />

              {quote && (
                <button
                  type="button"
                  className={cn(QUOTE_CLS, "cursor-pointer border-0 border-l-2 text-left")}
                  onClick={() => onSelectComment(c)}
                >
                  “{quote.slice(0, 220)}”
                </button>
              )}

              {isDeleted ? (
                <div className="lbl italic">Comment deleted</div>
              ) : editingId === c.comment_id ? (
                <InlineEditForm
                  value={editDraft}
                  onChange={setEditDraft}
                  people={otherPeople}
                  placeholder="Edit comment…"
                  ariaLabel="Edit comment"
                  saving={savingEdit}
                  onCancel={() => setEditingId(null)}
                  onSave={() => void submitEdit(c.comment_id)}
                />
              ) : (
                <div className="whitespace-pre-wrap text-[13px] [overflow-wrap:anywhere]">{c.body}</div>
              )}

              {settledVer && (
                <div>
                  <button
                    type="button"
                    className="link-btn text-[11.5px]"
                    onClick={() => onOpenVersion(settledVer.artifact_id)}
                  >
                    Settled in v{settledVer.version}
                  </button>
                </div>
              )}

              {replies.length > 0 && (
                <CommentReplies
                  me={me}
                  closed={closed}
                  otherPeople={otherPeople}
                  editingId={editingId}
                  setEditingId={setEditingId}
                  editDraft={editDraft}
                  setEditDraft={setEditDraft}
                  savingEdit={savingEdit}
                  submitEdit={submitEdit}
                  deleteComment={deleteComment}
                  replies={replies}
                />
              )}

              {!isDeleted && !closed && (
                <CommentReplyBox
                  otherPeople={otherPeople}
                  replyTargetId={replyTargetId}
                  setReplyTargetId={setReplyTargetId}
                  replyDraft={replyDraft}
                  setReplyDraft={setReplyDraft}
                  postingReply={postingReply}
                  submitReply={submitReply}
                  c={c}
                />
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
