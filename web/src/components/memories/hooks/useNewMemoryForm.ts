import { memoriesApi } from "@/lib/memories/memories-api";
import { type MemoryKind, type MemoryAuthority, type MemoryDetail } from "@/lib/memories/memory-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

type UseNewMemoryFormOptions = {
  loadAll: () => Promise<void>;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  setCreating: Dispatch<SetStateAction<boolean>>;
  newTitle: string;
  setNewTitle: Dispatch<SetStateAction<string>>;
  newBody: string;
  setNewBody: Dispatch<SetStateAction<string>>;
  newKind: MemoryKind;
  newAuthority: MemoryAuthority;
};
export function useNewMemoryForm({
  loadAll,
  setSelectedId,
  setCreating,
  newTitle,
  setNewTitle,
  newBody,
  setNewBody,
  newKind,
  newAuthority,
}: UseNewMemoryFormOptions) {
  const [newSubjectKey, setNewSubjectKey] = useState("");
  const [newKeywords, setNewKeywords] = useState("");
  const [newOptIn, setNewOptIn] = useState(false);
  const [savingNew, setSavingNew] = useState(false);
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBody.trim() || savingNew) return;
    setSavingNew(true);
    try {
      const kws = newKeywords
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const created = await memoriesApi.create({
        scope: "personal",
        kind: newKind,
        authority: newAuthority,
        title: newTitle.trim(),
        body: newBody.trim(),
        subject_key: newSubjectKey.trim() || undefined,
        keywords: kws,
        shared_room_opt_in: newOptIn && newAuthority === "directive",
      });
      toast.success("Personal memory saved across all your chats");
      setCreating(false);
      setNewTitle("");
      setNewBody("");
      setNewSubjectKey("");
      setNewKeywords("");
      setNewOptIn(false);
      await loadAll();
      setSelectedId(created.memory_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not save memory");
    } finally {
      setSavingNew(false);
    }
  };
  const [promotingPersonal, setPromotingPersonal] = useState(false);
  const handlePromoteSessionToPersonal = async (d: MemoryDetail) => {
    if (promotingPersonal) return;
    setPromotingPersonal(true);
    try {
      const created = await memoriesApi.create({
        scope: "personal",
        kind: d.kind,
        authority: d.authority,
        title: d.title,
        body: d.body,
        subject_key: d.subject_key || undefined,
        keywords: d.keywords ?? [],
        shared_room_opt_in: false,
      });
      toast.success("Saved to Personal scope — now applies across all your personal sessions");
      await loadAll();
      setSelectedId(created.memory_id);
    } catch (err) {
      toast.error((err as Error).message || "Could not promote memory to personal scope");
    } finally {
      setPromotingPersonal(false);
    }
  };
  return {
    newSubjectKey,
    setNewSubjectKey,
    newKeywords,
    setNewKeywords,
    newOptIn,
    setNewOptIn,
    savingNew,
    handleCreate,
    promotingPersonal,
    handlePromoteSessionToPersonal,
  };
}
