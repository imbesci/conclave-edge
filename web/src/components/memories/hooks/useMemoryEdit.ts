import { memoriesApi } from "@/lib/memories/memories-api";
import { useState } from "react";
import { toast } from "sonner";
import type { UseMemoryEditOptions } from "../memories-types";

export function useMemoryEdit({
  editAuthority,
  loadAll,
  detail,
  setEditing,
  editTitle,
  editBody,
  editKeywords,
  editOptIn,
  loadDetail,
}: UseMemoryEditOptions) {
  const [savingEdit, setSavingEdit] = useState(false);
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || savingEdit) return;
    setSavingEdit(true);
    try {
      const kws = editKeywords
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await memoriesApi.patch(detail.memory_id, {
        title: editTitle.trim(),
        body: editBody.trim(),
        keywords: kws,
        authority: editAuthority,
        shared_room_opt_in: detail.scope === "personal" ? editOptIn : undefined,
      });
      toast.success("Memory updated");
      setEditing(false);
      await Promise.all([loadAll(), loadDetail(detail.memory_id)]);
    } catch (err) {
      toast.error((err as Error).message || "Could not update memory");
    } finally {
      setSavingEdit(false);
    }
  };
  return { savingEdit, handleSaveEdit };
}
