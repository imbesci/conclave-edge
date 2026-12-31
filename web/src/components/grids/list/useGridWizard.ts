import { type Space, api } from "@/lib/api";
import type { GridQuestion, QuestionSet } from "@/lib/grids/grid-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

type UseGridWizardOptions = {
  activeSpaces: Space[];
  setWizardOpen: Dispatch<SetStateAction<boolean>>;
  roomMode: "existing" | "new";
  setRoomMode: Dispatch<SetStateAction<"existing" | "new">>;
  setWizardStep: Dispatch<SetStateAction<2 | 1 | 3>>;
  chosenSpaceId: string;
  setChosenSpaceId: Dispatch<SetStateAction<string>>;
  newRoomName: string;
  setNewRoomName: Dispatch<SetStateAction<string>>;
  newRoomMembers: string[];
  setNewRoomMembers: Dispatch<SetStateAction<string[]>>;
  setSelectedFileIds: Dispatch<SetStateAction<string[]>>;
};
export function useGridWizard({
  activeSpaces,
  setWizardOpen,
  roomMode,
  setRoomMode,
  setWizardStep,
  chosenSpaceId,
  setChosenSpaceId,
  newRoomName,
  setNewRoomName,
  newRoomMembers,
  setNewRoomMembers,
  setSelectedFileIds,
}: UseGridWizardOptions) {
  const [gridTitle, setGridTitle] = useState("");
  const [wizardQuestions, setWizardQuestions] = useState<GridQuestion[]>([]);
  const [wizardSetIds, setWizardSetIds] = useState<string[]>([]);
  const openWizard = () => {
    const defaultSpace = activeSpaces.find((s) => s.kind === "private") ?? activeSpaces[0];
    setRoomMode(defaultSpace ? "existing" : "new");
    setChosenSpaceId(defaultSpace?.space_id ?? "");
    setNewRoomName("");
    setNewRoomMembers([]);
    setSelectedFileIds([]);
    setGridTitle("");
    setWizardQuestions([]);
    setWizardSetIds([]);
    setWizardStep(1);
    setWizardOpen(true);
  };
  const [creatingRoom, setCreatingRoom] = useState(false);
  const handleWizardStep1Next = async () => {
    if (roomMode === "new") {
      const trimmed = newRoomName.trim();
      if (!trimmed) return void toast.error("Enter a name for the new data room.");
      setCreatingRoom(true);
      try {
        const created = await api.newRoom(trimmed, newRoomMembers);
        setChosenSpaceId(created.space_id);
        setRoomMode("existing");
        if (!gridTitle.trim()) setGridTitle(`${trimmed} — Review`);
        setWizardStep(2);
      } catch (err) {
        toast.error((err as Error).message || "Could not create room");
      } finally {
        setCreatingRoom(false);
      }
      return;
    }
    if (!chosenSpaceId) return void toast.error("Choose a space first.");
    const sp = activeSpaces.find((s) => s.space_id === chosenSpaceId);
    if (!gridTitle.trim() && sp) setGridTitle(`${sp.name} — Review`);
    setWizardStep(2);
  };
  const applyQuestionSetToWizard = (s: QuestionSet) => {
    const existingTitles = new Set(wizardQuestions.map((q) => q.title.toLowerCase()));
    const toAdd = s.questions.filter((q) => !existingTitles.has(q.title.toLowerCase()));
    setWizardQuestions([...wizardQuestions, ...toAdd].slice(0, 40));
    if (!s.starter && !wizardSetIds.includes(s.set_id)) {
      setWizardSetIds((prev) => [...prev, s.set_id].slice(0, 10));
    }
    toast.success(`Added ${toAdd.length} question${toAdd.length === 1 ? "" : "s"} from “${s.name}”`);
  };
  return {
    gridTitle,
    setGridTitle,
    wizardQuestions,
    setWizardQuestions,
    wizardSetIds,
    openWizard,
    creatingRoom,
    handleWizardStep1Next,
    applyQuestionSetToWizard,
  };
}
