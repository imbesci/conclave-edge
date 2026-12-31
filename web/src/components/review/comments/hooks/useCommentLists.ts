import { useSpace } from "@/lib/rooms/space-context";
import { useMemo, useState } from "react";
import type { CommentsPanelProps } from "../comments-panel-props";
import { useApplyTarget } from "./useApplyTarget";

export function useCommentLists({
  spaceId,
  me,
  artifact,
  mode,
  versions,
  comments,
  reviews,
  people,
  selectedCommentId,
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
  const applyTarget = useApplyTarget({
    spaceId,
    artifact,
    mode,
    reviews,
    selectedCommentId,
    openComments,
    setCheckedIds,
  });
  const [posting, setPosting] = useState(false);
  const [draftBody, setDraftBody] = useState("");
  const [manualAnchorRef, setManualAnchorRef] = useState("");
  return {
    closed,
    otherPeople,
    openComments,
    resolvedComments,
    filter,
    setFilter,
    visibleComments,
    versionById,
    checkedIds,
    setCheckedIds,
    applyTarget,
    posting,
    setPosting,
    draftBody,
    setDraftBody,
    manualAnchorRef,
    setManualAnchorRef,
  };
}
