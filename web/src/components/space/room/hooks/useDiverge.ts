import { type ThreadModelPref, type Message, api } from "@/lib/api";
import { useState } from "react";
import { toast } from "sonner";
import { usePanelState } from "./usePanelState";

type UseDivergeOptions = {
  spaceId: string;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  modelPref: ThreadModelPref;
  refreshSpaceData: (sid: string) => Promise<void>;
  panels: ReturnType<typeof usePanelState>;
};

export function useDiverge({
  spaceId,
  onRefreshSpaces,
  onSelectSpace,
  modelPref,
  refreshSpaceData,
  panels,
}: UseDivergeOptions) {
  const {
    divergeMessage,
    setDivergeMessage,
    divergePrompt,
    setDivergePrompt,
    divergeName,
    setDivergeName,
    diverging,
    setDiverging,
  } = panels;

  const openDiverge = (m: Message) => {
    setDivergeMessage(m);
    setDivergePrompt("");
    setDivergeName("");
  };
  const submitDiverge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!divergeMessage || diverging) return;
    setDiverging(true);
    const openingQuestion = divergePrompt.trim();
    let created: Awaited<ReturnType<typeof api.forkSpace>>;
    try {
      created = await api.forkSpace(spaceId, {
        up_to_message_id: divergeMessage.message_id,
        name: divergeName.trim() || undefined,
      });
    } catch (err) {
      toast.error((err as Error).message || "Could not diverge from this message");
      setDiverging(false);
      return;
    }

    setDivergeMessage(null);
    setDivergePrompt("");
    setDivergeName("");
    onRefreshSpaces();
    onSelectSpace(created.space_id);

    if (openingQuestion) {
      try {
        await api.startRun(created.space_id, openingQuestion, undefined, undefined, undefined, {
          model_id: modelPref.modelId,
          thinking_level: modelPref.thinkingLevel,
        });
        toast.success(
          `Diverged into new personal session (${created.copied_messages} message${created.copied_messages === 1 ? "" : "s"} carried over)`,
        );
      } catch (err) {
        toast.warning(
          `Diverged into new session, but the opening question could not be sent: ${(err as Error).message || "try sending below"}`,
        );
      }
    } else {
      toast.success(
        `Diverged into new personal session (${created.copied_messages} message${created.copied_messages === 1 ? "" : "s"} carried over)`,
      );
    }
    setDiverging(false);
  };
  const [uploading, setUploading] = useState(false);
  const handleUploadFromAside = async (list: FileList) => {
    setUploading(true);
    try {
      for (const f of Array.from(list)) {
        await api.uploadFile(spaceId, f, { postMessage: true });
      }
      toast.success(`Uploaded ${list.length} file${list.length === 1 ? "" : "s"}`);
      void refreshSpaceData(spaceId);
    } catch (err) {
      toast.error((err as Error).message || "Upload failed");
    } finally {
      setUploading(false);
    }
  };
  return { openDiverge, submitDiverge, uploading, handleUploadFromAside };
}
