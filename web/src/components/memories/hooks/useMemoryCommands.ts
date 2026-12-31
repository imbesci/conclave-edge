import type { Space } from "@/lib/api";
import { isTitleDerivedFromBody, memoryScopeMeta } from "@/lib/memories/memory-text";
import type { MemoryAuthority } from "@/lib/memories/memory-types";
import { useState, useMemo } from "react";
import { useMemoriesState } from "./useMemoriesState";
import { useMemoryActions } from "./useMemoryActions";
import { useMemoryEdit } from "./useMemoryEdit";
import { useNewMemoryForm } from "./useNewMemoryForm";
import { usePublishRequests } from "./usePublishRequests";

export function useMemoryCommands(spaces: Space[], memoriesState: ReturnType<typeof useMemoriesState>) {
  const {
    memoryLibrary,
    memorySelection,
    setPublishOpen,
    detail,
    setEditing,
    editTitle,
    editBody,
    editKeywords,
    editOptIn,
    setShareOpen,
    loadDetail,
    newAuthority,
    setCreating,
    newTitle,
    setNewTitle,
    newBody,
    setNewBody,
    newKind,
  } = memoriesState;
  const { editAuthority, loadAll } = memoryLibrary;
  const { selectedId, setSelectedId } = memorySelection;
  const newMemoryForm = useNewMemoryForm({
    loadAll,
    setSelectedId,
    setCreating,
    newTitle,
    setNewTitle,
    newBody,
    setNewBody,
    newKind,
    newAuthority,
  });
  const memoryEdit = useMemoryEdit({
    editAuthority,
    loadAll,
    detail,
    setEditing,
    editTitle,
    editBody,
    editKeywords,
    editOptIn,
    loadDetail,
  });
  const memoryActions = useMemoryActions({
    loadAll,
    selectedId,
    setSelectedId,
    detail,
    setShareOpen,
    loadDetail,
  });
  const [publishAuthority, setPublishAuthority] = useState<MemoryAuthority>("directive");
  const [publishKind, setPublishKind] = useState<
    "publish_division" | "publish_space" | "upgrade_room_directive"
  >("publish_division");
  const [publishTargetId, setPublishTargetId] = useState("");
  const publishRequests = usePublishRequests({
    loadAll,
    detail,
    setPublishOpen,
    loadDetail,
    publishKind,
    publishTargetId,
    publishAuthority,
  });
  const nonPersonalSpaces = useMemo(() => spaces.filter((s) => s.kind !== "personal" && !s.closed), [spaces]);
  const detailDerived = detail ? isTitleDerivedFromBody(detail.title, detail.body) : false;
  const detailScope = detail ? memoryScopeMeta(detail.effective_scope || detail.scope) : null;
  return {
    newMemoryForm,
    memoryEdit,
    memoryActions,
    publishAuthority,
    setPublishAuthority,
    publishKind,
    setPublishKind,
    publishTargetId,
    setPublishTargetId,
    publishRequests,
    nonPersonalSpaces,
    detailDerived,
    detailScope,
  };
}
