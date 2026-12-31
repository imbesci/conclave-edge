import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { PlatformConfig, Division, DivisionChoices } from "@/lib/api";
import type { CatalogServer } from "@/lib/agents/tool-choice";
import type { Dispatch, SetStateAction } from "react";
import type { DivisionForm } from "./divisions-types";
import { DivisionSettingsFields } from "./DivisionSettingsFields";

type EditDivisionModalProps = {
  manageIn: string[];
  mayRelax: boolean;
  platform: PlatformConfig | undefined;
  noCatalog: boolean;
  servers: CatalogServer[] | null;
  editDiv: Division | null;
  setEditDiv: Dispatch<SetStateAction<Division | null>>;
  pick: DivisionChoices | null;
  pickFailed: boolean;
  firmStrict: boolean;
  divForm: DivisionForm;
  setDivForm: Dispatch<SetStateAction<DivisionForm>>;
  divChanged: boolean;
  savingDiv: boolean;
  saveDiv: (e: React.FormEvent) => Promise<undefined>;
};
export function EditDivisionModal({
  manageIn,
  mayRelax,
  platform,
  noCatalog,
  servers,
  editDiv,
  setEditDiv,
  pick,
  pickFailed,
  firmStrict,
  divForm,
  setDivForm,
  divChanged,
  savingDiv,
  saveDiv,
}: EditDivisionModalProps) {
  return (
    <Modal
      open={Boolean(editDiv)}
      onOpenChange={(v) => !v && setEditDiv(null)}
      title={`Edit ${editDiv?.display_name ?? ""}`}
      ariaLabel="Edit division"
      formId="div-edit-form"
      onSubmit={(e) => void saveDiv(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setEditDiv(null)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={savingDiv}>
            {savingDiv ? "Saving…" : "Save division"}
          </Button>
        </>
      }
    >
      {divChanged && (
        <div className="safe-note !mt-0" role="status">
          Someone else changed this division while you were editing. The form shows the new settings with your
          edits kept. Check them before you save.
        </div>
      )}
      {editDiv &&
        (() => {
          const full = manageIn.includes(editDiv.division_id);
          const set = (patch: Partial<DivisionForm>) => setDivForm((f) => ({ ...f, ...patch }));
          const ceiling = editDiv.enabled_tools;
          const mustLimit = !full && ceiling.length > 0;
          return (
            <DivisionSettingsFields
              mayRelax={mayRelax}
              platform={platform}
              noCatalog={noCatalog}
              servers={servers}
              editDiv={editDiv}
              pick={pick}
              pickFailed={pickFailed}
              firmStrict={firmStrict}
              divForm={divForm}
              full={full}
              set={set}
              ceiling={ceiling}
              mustLimit={mustLimit}
            />
          );
        })()}
    </Modal>
  );
}
