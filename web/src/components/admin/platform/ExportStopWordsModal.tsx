import { Modal } from "@/components/ui/Modal";
import { EXPORT_CHECKS, writeExportPattern } from "@/lib/files/export-check";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction, JSX } from "react";
import { PickList, PickField } from "../pickers/AdmissionPicker";
import { AdminField } from "../shared/AdminFields";
import type { Open } from "./platform-types";

type ExportStopWordsModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  exportCheck: { ticked: string[]; own: string };
  sample: string;
  setSample: Dispatch<SetStateAction<string>>;
  exportTrial: { problem: string } | { stops: boolean };
  setExport: (ticked: string[], own: string) => void;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  done: JSX.Element;
};
export function ExportStopWordsModal({
  may,
  exportCheck,
  sample,
  setSample,
  exportTrial,
  setExport,
  open,
  setOpen,
  done,
}: ExportStopWordsModalProps) {
  return (
    <Modal
      open={open === "export"}
      onOpenChange={(v) => !v && setOpen(null)}
      title="Text that stops an export"
      footer={done}
    >
      <span className="lbl">
        An agent can’t export a file, or save a report, that has any of this in it. Passwords and keys are
        always stopped.
      </span>
      <PickField label="Stop when it has">
        <PickList
          label="Stop when it has"
          disabled={!may.safety}
          options={EXPORT_CHECKS}
          value={exportCheck.ticked}
          onChange={(ticked) => setExport(ticked, exportCheck.own)}
        />
      </PickField>
      <AdminField
        label="Your own pattern (optional)"
        hint="A regular expression, for example a project’s code name: Project (Orion|Vega)"
      >
        <input
          disabled={!may.safety}
          className="font-mono"
          maxLength={Math.max(
            exportCheck.own.length,
            499 - writeExportPattern(exportCheck.ticked, "").length,
          )}
          value={exportCheck.own}
          onChange={(e) => setExport(exportCheck.ticked, e.target.value)}
        />
      </AdminField>
      {"problem" in exportTrial && (
        <span role="alert" className="lbl text-[var(--alert-ink)]">
          This pattern may not work: {exportTrial.problem}. It is checked again when you save.
        </span>
      )}
      <AdminField label="Try it">
        <input
          value={sample}
          onChange={(e) => setSample(e.target.value)}
          placeholder="Type or paste some text"
        />
      </AdminField>
      {sample && "stops" in exportTrial && (
        <span role="status" className={cn("lbl", exportTrial.stops && "text-[var(--alert-ink)]")}>
          {exportTrial.stops ? "This would be stopped." : "This would go through."}
        </span>
      )}
    </Modal>
  );
}
