import { closingApi } from "@/lib/account/access";
import { type SpaceDetail, api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { type Dispatch, type SetStateAction, type RefObject, useState, useRef } from "react";
import { toast } from "sonner";

type UseRoomLifecycleOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onLeftSpace: () => void;
  space: SpaceDetail | undefined;
  setSpace: Dispatch<SetStateAction<SpaceDetail | undefined>>;
  spaceFetchSeqRef: RefObject<number>;
  refreshSpaceData: (sid: string) => Promise<void>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
};

type UseRoomClosingOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onLeftSpace: () => void;
  space: SpaceDetail | undefined;
  setSpace: Dispatch<SetStateAction<SpaceDetail | undefined>>;
  refreshSpaceData: (sid: string) => Promise<void>;
};

function useRoomClosing({
  spaceId,
  onRefreshSpaces,
  onLeftSpace,
  space,
  setSpace,
  refreshSpaceData,
}: UseRoomClosingOptions) {
  const [closing, setClosing] = useState(false);
  const setClosed = async (what: typeof closingApi.close) => {
    setClosing(true);
    try {
      const state = await what(spaceId);
      setSpace((s) => (s?.space_id === spaceId ? { ...s, ...state } : s));
      void refreshSpaceData(spaceId);
      onRefreshSpaces();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setClosing(false);
    }
  };
  const closeRoom = async () => {
    if (
      await confirmDialog({
        title: `Close “${space!.name}”?`,
        body: "Everyone in it can still read it, but nobody can change it. Runs, workflows and schedules in it stop. You can reopen it later.",
        confirm: "Close room",
      })
    )
      await setClosed(closingApi.close);
  };
  const reopenRoom = () => setClosed(closingApi.reopen);
  const [exporting, setExporting] = useState(false);
  const exportRecord = async () => {
    setExporting(true);
    const making = closingApi.record(space!);
    toast.promise(making, {
      loading: "Making the record…",
      success: "The record is in your downloads",
      error: (err: Error) => err.message,
    });
    await making.catch(() => undefined);
    setExporting(false);
  };
  const handleLeaveSpace = async () => {
    if (!space) return;
    if (
      !(await confirmDialog({
        title: `Leave “${space.name}”?`,
        body: "You'll stop seeing its messages and files.",
        confirm: "Leave",
        danger: true,
      }))
    )
      return;
    try {
      await api.leave(space.space_id);
      toast.success(`Left ${space.name}`);
      onRefreshSpaces();
      onLeftSpace();
    } catch (err) {
      toast.error((err as Error).message || "Could not leave space");
    }
  };
  return { closing, closeRoom, reopenRoom, exporting, exportRecord, handleLeaveSpace };
}

export function useRoomLifecycle({
  spaceId,
  onRefreshSpaces,
  onLeftSpace,
  space,
  setSpace,
  spaceFetchSeqRef,
  refreshSpaceData,
  setRenaming,
}: UseRoomLifecycleOptions) {
  const { closing, closeRoom, reopenRoom, exporting, exportRecord, handleLeaveSpace } = useRoomClosing({
    spaceId,
    onRefreshSpaces,
    onLeftSpace,
    space,
    setSpace,
    refreshSpaceData,
  });
  const [renameDraft, setRenameDraft] = useState("");
  const renameOriginRef = useRef("");
  const savePersonalRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!space || !trimmed || trimmed === space.name || trimmed === renameOriginRef.current.trim()) {
      setRenaming(false);
      return;
    }
    try {
      const spaceSeq = ++spaceFetchSeqRef.current;
      const updated = await api.updateSpace(space.space_id, { name: trimmed });
      if (spaceFetchSeqRef.current === spaceSeq) {
        setSpace((s) => (s ? { ...s, name: updated.name } : s));
      }
      setRenaming(false);
      onRefreshSpaces();
    } catch (err) {
      toast.error((err as Error).message || "Could not rename session");
    }
  };
  return {
    closing,
    closeRoom,
    reopenRoom,
    exporting,
    exportRecord,
    handleLeaveSpace,
    renameDraft,
    setRenameDraft,
    renameOriginRef,
    savePersonalRename,
  };
}
