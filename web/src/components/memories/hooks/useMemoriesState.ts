import type { MemoryDetail, MemoryAuthority, MemoryKind } from "@/lib/memories/memory-types";
import { useState } from "react";
import { type MemoriesTab, VALID_TABS } from "../memories-types";
import { useMemoryDetail } from "./useMemoryDetail";
import { useMemoryLibrary } from "./useMemoryLibrary";
import { useMemorySelection } from "./useMemorySelection";
import { useVisibleMemories } from "./useVisibleMemories";

export function useMemoriesState(initialTab: string | undefined, focusMemoryId: string | undefined) {
  const startTab: MemoriesTab =
    initialTab && VALID_TABS.has(initialTab as MemoriesTab) ? (initialTab as MemoriesTab) : "personal";
  const [query, setQuery] = useState("");
  const memoryLibrary = useMemoryLibrary(query);
  const { memories, requests, setEditAuthority } = memoryLibrary;
  const [tab, setTab] = useState<MemoriesTab>(startTab);
  const memorySelection = useMemorySelection(initialTab, focusMemoryId, setTab);
  const { selectedId } = memorySelection;
  const [publishOpen, setPublishOpen] = useState(false);
  const [detail, setDetail] = useState<MemoryDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editKeywords, setEditKeywords] = useState("");
  const [editOptIn, setEditOptIn] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const loadDetail = useMemoryDetail({
    setEditAuthority,
    selectedId,
    setPublishOpen,
    setDetail,
    setDetailLoading,
    setEditing,
    setEditTitle,
    setEditBody,
    setEditKeywords,
    setEditOptIn,
    setShareOpen,
  });
  const visibleMemoriesState = useVisibleMemories(memories, requests, tab);
  const [newAuthority, setNewAuthority] = useState<MemoryAuthority>("directive");
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newKind, setNewKind] = useState<MemoryKind>("preference");
  return {
    query,
    setQuery,
    memoryLibrary,
    tab,
    setTab,
    memorySelection,
    publishOpen,
    setPublishOpen,
    detail,
    detailLoading,
    editing,
    setEditing,
    editTitle,
    setEditTitle,
    editBody,
    setEditBody,
    editKeywords,
    setEditKeywords,
    editOptIn,
    setEditOptIn,
    shareOpen,
    setShareOpen,
    loadDetail,
    visibleMemoriesState,
    newAuthority,
    setNewAuthority,
    creating,
    setCreating,
    newTitle,
    setNewTitle,
    newBody,
    setNewBody,
    newKind,
    setNewKind,
  };
}
