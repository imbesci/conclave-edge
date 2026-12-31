import { type Space, api } from "@/lib/api";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import { people } from "./divisions-helpers";
import type { Mode } from "./divisions-types";

export function useAdmissionPreview(
  onChanged: () => void,
  admSpace: Space | null,
  setAdmSpace: Dispatch<SetStateAction<Space | null>>,
  adm: { rule: string[][]; mode: Mode },
) {
  const admissionPayload = () => ({
    admission: adm.rule.filter((line) => line.length > 0),
    label_mode: adm.mode,
  });
  const [admBusy, setAdmBusy] = useState(false);
  const [admPreview, setAdmPreview] = useState<{
    current_members: number;
    would_remove_count: number;
    running_tasks_to_cancel: number;
    permitted_labels_before: number;
    permitted_labels_after: number;
  } | null>(null);
  const runAdmission = async (apply: boolean) => {
    if (!admSpace || admBusy) return;
    if (admissionPayload().admission.length === 0) return void toast.error("Choose who can join.");
    setAdmBusy(true);
    try {
      if (apply) {
        const res = await api.updateAdmission(admSpace.space_id, admissionPayload());
        toast.success(
          res.removed_count ? `Saved. ${people(res.removed_count)} removed from the room.` : "Saved",
        );
        setAdmSpace(null);
        onChanged();
      } else {
        setAdmPreview(await api.previewAdmission(admSpace.space_id, admissionPayload()));
      }
    } catch (err) {
      toast.error(
        (err as Error).message || (apply ? "Could not change who can join" : "Could not check the effect"),
      );
    } finally {
      setAdmBusy(false);
    }
  };
  return { admBusy, admPreview, setAdmPreview, runAdmission };
}
