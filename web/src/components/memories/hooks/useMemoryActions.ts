import { confirmDialog } from "@/lib/interface/confirm";
import { memoriesApi } from "@/lib/memories/memories-api";
import { type MemoryDetail, type GovernedMemory } from "@/lib/memories/memory-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

type UseMemoryActionsOptions = {
  loadAll: () => Promise<void>;
  selectedId: string | null;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  detail: MemoryDetail | null;
  setShareOpen: Dispatch<SetStateAction<boolean>>;
  loadDetail: (id: string) => Promise<void>;
};
function useCandidateActions(
  loadAll: () => Promise<void>,
  selectedId: string | null,
  setSelectedId: Dispatch<SetStateAction<string | null>>,
  loadDetail: (id: string) => Promise<void>,
) {
  const handleConfirmCandidate = async (m: GovernedMemory) => {
    let confirmUntrusted = false;
    if (m.untrusted) {
      const ok = await confirmDialog({
        title: `Confirm untrusted candidate “${m.title}”?`,
        body: "This candidate originated during a run that read untrusted external data. Only activate it if you have verified its exact text.",
        confirm: "Verify & activate",
        danger: true,
      });
      if (!ok) return;
      confirmUntrusted = true;
    }
    try {
      await memoriesApi.confirm(m.memory_id, confirmUntrusted ? { confirm_untrusted: true } : undefined);
      toast.success(`"${m.title}" is now active across sessions`);
      await loadAll();
      if (selectedId === m.memory_id) await loadDetail(m.memory_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not confirm memory");
    }
  };
  const handleUndo = async (m: GovernedMemory) => {
    try {
      const res = await memoriesApi.undo(m.memory_id);
      toast.success(res.restored_memory_id ? "Undone and restored previous memory" : "Memory removed");
      setSelectedId(res.restored_memory_id ?? null);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not undo memory");
    }
  };
  const handleDelete = async (m: GovernedMemory) => {
    const scopeNote =
      m.scope === "personal" || m.scope === "session"
        ? "Only metadata and a SHA-256 hash remain in the audit ledger."
        : "Room and division changes are recorded in the audit ledger.";
    const ok = await confirmDialog({
      title: `Delete “${m.title}”?`,
      body: scopeNote,
      confirm: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await memoriesApi.remove(m.memory_id);
      toast.success("Memory deleted");
      if (selectedId === m.memory_id) setSelectedId(null);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete memory");
    }
  };
  return { handleConfirmCandidate, handleUndo, handleDelete };
}

export function useMemoryActions({
  loadAll,
  selectedId,
  setSelectedId,
  detail,
  setShareOpen,
  loadDetail,
}: UseMemoryActionsOptions) {
  const { handleConfirmCandidate, handleUndo, handleDelete } = useCandidateActions(
    loadAll,
    selectedId,
    setSelectedId,
    loadDetail,
  );
  const [shareRecipients, setShareRecipients] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [sharing, setSharing] = useState(false);
  const handleShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || sharing) return;
    const ids = shareRecipients
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!ids.length) {
      toast.error("Enter at least one colleague principal ID");
      return;
    }
    setSharing(true);
    try {
      await memoriesApi.share(detail.memory_id, ids, shareNote.trim());
      toast.success("Share offer sent");
      setShareOpen(false);
      setShareRecipients("");
      setShareNote("");
      await Promise.all([loadAll(), loadDetail(detail.memory_id)]);
    } catch (err) {
      toast.error((err as Error).message || "Could not share memory");
    } finally {
      setSharing(false);
    }
  };
  return {
    handleConfirmCandidate,
    handleUndo,
    handleDelete,
    shareRecipients,
    setShareRecipients,
    shareNote,
    setShareNote,
    sharing,
    handleShareSubmit,
  };
}
