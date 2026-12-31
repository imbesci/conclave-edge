import type { Artifact, ThreadModelPref } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { type ReviewRole } from "@/lib/review/review-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { MAX_APPLY } from "../comments-constants";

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

type UseApplyRunOptions = {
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

function useReviewApplying(
  {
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
  }: UseApplyRunOptions,
  applyInstruction: string,
  setApplyInstruction: Dispatch<SetStateAction<string>>,
  applyRole: ReviewRole,
) {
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
  return { applying, applyError, startApply, cancellingId, cancelReview, reapplyReview };
}

function useApplyRun(options: UseApplyRunOptions): {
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
  const { applying, applyError, startApply, cancellingId, cancelReview, reapplyReview } = useReviewApplying(
    options,
    applyInstruction,
    setApplyInstruction,
    applyRole,
  );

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

export function useApplyComments({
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
  } = useApplyRun({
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
