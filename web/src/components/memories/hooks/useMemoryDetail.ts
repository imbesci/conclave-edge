import { memoriesApi } from "@/lib/memories/memories-api";
import { useCallback, useEffect } from "react";
import { toast } from "sonner";
import type { UseMemoryDetailOptions } from "../memories-types";

export function useMemoryDetail({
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
}: UseMemoryDetailOptions) {
  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setEditing(false);
    setShareOpen(false);
    setPublishOpen(false);
    try {
      const d = await memoriesApi.get(id);
      setDetail(d);
      setEditTitle(d.title);
      setEditBody(d.body);
      setEditKeywords((d.keywords ?? []).join(", "));
      setEditAuthority(d.authority);
      setEditOptIn(d.shared_room_opt_in);
    } catch (err) {
      toast.error((err as Error).message || "Could not load memory detail");
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);
  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setDetail(null);
  }, [selectedId, loadDetail]);
  return loadDetail;
}
