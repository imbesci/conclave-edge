import { NumberSelect } from "../pickers/NumberSelect";
import { PickList, PickField } from "../pickers/AdmissionPicker";
import { AdminDetailsBox, AdminField } from "../shared/AdminFields";
import type { ConnectorForm } from "./connectors-types";

export const seconds = (n: number) =>
  n === 1 ? "1 second" : n < 60 || n % 60 ? `${n} seconds` : n === 60 ? "1 minute" : `${n / 60} minutes`;
type ConnectorAdvancedDetailsProps = {
  connForm: ConnectorForm;
  set: (patch: Partial<ConnectorForm>) => void;
  itsTools: { id: string; label: string; about: string | undefined }[];
};
export function ConnectorAdvancedDetails({ connForm, set, itsTools }: ConnectorAdvancedDetailsProps) {
  return (
    <AdminDetailsBox summary="More">
      <div className="mt-2.5 flex flex-col gap-3">
        <AdminField label="Advice for agents (optional)">
          <textarea
            rows={2}
            className="w-full resize-y"
            value={connForm.instructions}
            onChange={(e) => set({ instructions: e.target.value })}
            placeholder="Check that the purchase order matches before you post a bill."
          />
        </AdminField>
        <AdminField label="Give up on a call after">
          <NumberSelect
            presets={[10, 30, 60, 120, 300]}
            words={seconds}
            value={connForm.timeout_seconds}
            onChange={(timeout_seconds) => set({ timeout_seconds })}
          />
        </AdminField>
        <PickField
          label="Tools that only read"
          hint={
            itsTools.length
              ? "These run without approval, and are tried again when something goes wrong."
              : undefined
          }
        >
          {itsTools.length ? (
            <PickList
              label="Tools that only read"
              options={itsTools}
              value={connForm.replay_safe_tools}
              onChange={(replay_safe_tools) => set({ replay_safe_tools })}
            />
          ) : (
            <span className="lbl">
              Save the connector and press “Refresh tools”. Then you can tick them here.
            </span>
          )}
        </PickField>
      </div>
    </AdminDetailsBox>
  );
}
