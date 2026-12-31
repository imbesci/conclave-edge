import { type SpaceDetail, api } from "@/lib/api";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

export function useNewPin(
  space: SpaceDetail,
  onMemoriesChanged: () => void,
  setPinFormOpen: Dispatch<SetStateAction<boolean>>,
) {
  const [pinTitle, setPinTitle] = useState("");
  const [pinBody, setPinBody] = useState("");
  const [pinning, setPinning] = useState(false);
  const createPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinBody.trim() || pinning) return;
    setPinning(true);
    try {
      await api.createMemory(space.space_id, {
        title: pinTitle.trim() || "Pinned note",
        body: pinBody.trim(),
      });
      setPinTitle("");
      setPinBody("");
      setPinFormOpen(false);
      toast.success("Pinned to room context");
      onMemoriesChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not pin note");
    } finally {
      setPinning(false);
    }
  };
  return { pinTitle, setPinTitle, pinBody, setPinBody, pinning, createPin };
}
