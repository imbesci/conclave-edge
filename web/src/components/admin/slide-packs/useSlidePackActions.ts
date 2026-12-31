import { type SlidePackDetail, slidePacksApi, type SlidePack } from "@/lib/files/slide-packs";
import { type Dispatch, type SetStateAction, useState } from "react";

type UseSlidePackActionsOptions = {
  setError: Dispatch<SetStateAction<string | null>>;
  load: () => Promise<void>;
  expandedId: string | null;
  setExpandedId: Dispatch<SetStateAction<string | null>>;
  details: Record<string, SlidePackDetail>;
  setDetails: Dispatch<SetStateAction<Record<string, SlidePackDetail>>>;
  setIconQuery: Dispatch<SetStateAction<string>>;
};

export function useSlidePackActions({
  setError,
  load,
  expandedId,
  setExpandedId,
  details,
  setDetails,
  setIconQuery,
}: UseSlidePackActionsOptions) {
  async function toggleExpand(packId: string) {
    if (expandedId === packId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(packId);
    setIconQuery("");
    if (!details[packId]) {
      try {
        const d = await slidePacksApi.get(packId);
        setDetails((cur) => ({ ...cur, [packId]: d }));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load slide pack details.");
      }
    }
  }
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  async function handleSetDefault(pack: SlidePack, nextDefault: boolean) {
    setBusyId(pack.pack_id);
    setError(null);
    setNotice(null);
    try {
      await slidePacksApi.patchJson(pack.pack_id, {
        is_default: nextDefault,
        ...(nextDefault ? { enabled: true } : {}),
      });
      setNotice(
        nextDefault
          ? `"${pack.name}" is now the active default for ${pack.scope_label}.`
          : `Removed default status from "${pack.name}".`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update default slide pack.");
    } finally {
      setBusyId(null);
    }
  }
  async function handleToggleEnabled(pack: SlidePack) {
    setBusyId(pack.pack_id);
    setError(null);
    try {
      await slidePacksApi.patchJson(pack.pack_id, { enabled: !pack.enabled });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update slide pack.");
    } finally {
      setBusyId(null);
    }
  }
  async function handleArchive(pack: SlidePack) {
    setBusyId(pack.pack_id);
    setError(null);
    try {
      await slidePacksApi.archive(pack.pack_id);
      if (expandedId === pack.pack_id) setExpandedId(null);
      setNotice(`Archived "${pack.name}".`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive slide pack.");
    } finally {
      setBusyId(null);
    }
  }
  return { toggleExpand, notice, setNotice, busyId, handleSetDefault, handleToggleEnabled, handleArchive };
}
